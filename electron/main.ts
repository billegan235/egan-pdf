import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, session, shell, systemPreferences } from "electron";
import { AiLiveSessionManager } from "./aiLiveSession";
import {
  analyzeDocumentWithAi,
  classifyDocumentForEfolder,
  draftEmailWithAi,
  runAiCommand,
  runSignatureAudit,
  testGeminiConnection,
} from "./aiService";
import {
  clearStoredGeminiApiKey,
  getAiStatus,
  saveAiSettings,
  saveStoredGeminiApiKey,
} from "./aiStore";
import { convertFileToSource } from "./converter";
import { classifyFileExtension, SUPPORTED_EXTENSIONS } from "./converterLogic";
import { EncompassApiClient } from "./encompassClient";
import {
  clearStoredEncompassCredentials,
  loadEncompassPublicMeta,
  loadStoredEncompassCredentials,
  saveStoredEncompassCredentials,
} from "./encompassStore";
import { searchLocalFilesWithAi } from "./localFileFinder";
import {
  createOutlookDraft,
  downloadOutlookAttachment,
  searchOutlookAttachments,
  signInWithMicrosoft,
} from "./outlookClient";
import { clearOutlookTokens, getOutlookStatus } from "./outlookStore";
import {
  MAX_RECENT_FILES,
  formatRecentFolder,
  removeRecentFile,
  sanitizeRecentFiles,
  upsertRecentFile,
} from "./recentsLogic";
import {
  checkForUpdates,
  downloadUpdate,
  getUpdateStatus,
  initAutoUpdater,
  installUpdate,
  openReleasesPage,
} from "./updater";
import type {
  AiCommandMessage,
  AiDocumentContext,
  AiSettings,
  EncompassCredentials,
  EncompassUploadPayload,
  OpenFileResult,
  OutlookDraftPayload,
  PageSourceFileResult,
  PrintPdfDirectPayload,
  PrintWindowOptions,
  RecentFileEntry,
  SavedStamp,
} from "./types";

const isDev = Boolean(process.env.VITE_DEV_SERVER_URL) || !app.isPackaged;
const DEV_URL = process.env.VITE_DEV_SERVER_URL || "http://127.0.0.1:5176";
const IS_WIN = process.platform === "win32";

interface WindowEntry {
  win: BrowserWindow;
  ready: boolean;
  pendingItems: Array<
    { kind: "path"; filePath: string } | { kind: "file"; file: OpenFileResult }
  >;
}

const windows = new Map<number, WindowEntry>();
const windowCopyCutState = new Map<number, { canCopy: boolean; canCut: boolean }>();
let lastFocusedWindowId: number | null = null;
const startupPendingPaths: string[] = [];

const HUB_ESIGN_ORIGIN = "https://hub.billegan.com";
const HUB_ESIGN_URL = "https://hub.billegan.com/hub/esign";
let esignWindow: BrowserWindow | null = null;
let pendingEsignPdf: { filename: string; bytes: Uint8Array } | null = null;

const encompassClient = new EncompassApiClient();
const aiLiveManager = new AiLiveSessionManager();

function getTargetWindowEntry(): WindowEntry | null {
  const focused = BrowserWindow.getFocusedWindow();
  if (focused && !focused.isDestroyed()) {
    const entry = windows.get(focused.id);
    if (entry) return entry;
  }
  if (lastFocusedWindowId !== null) {
    const entry = windows.get(lastFocusedWindowId);
    if (entry && !entry.win.isDestroyed()) return entry;
  }
  for (const entry of windows.values()) {
    if (!entry.win.isDestroyed()) return entry;
  }
  return null;
}

function extractSupportedPathsFromArgv(argv: string[]): string[] {
  return argv.filter((arg) => {
    if (!arg || arg.startsWith("-")) return false;
    return classifyFileExtension(arg) !== "unsupported" && fs.existsSync(arg);
  });
}

function getRecentsFilePath(): string {
  return path.join(app.getPath("userData"), "recent-files.json");
}

function loadRecentFiles(): RecentFileEntry[] {
  try {
    const fp = getRecentsFilePath();
    if (!fs.existsSync(fp)) return [];
    const parsed = JSON.parse(fs.readFileSync(fp, "utf8")) as unknown;
    return sanitizeRecentFiles(parsed, MAX_RECENT_FILES, IS_WIN);
  } catch {
    return [];
  }
}

function broadcastRecentFiles(entries: RecentFileEntry[]): void {
  for (const entry of windows.values()) {
    if (!entry.win.isDestroyed()) {
      entry.win.webContents.send("recents:updated", entries);
    }
  }
}

function saveRecentFiles(entries: RecentFileEntry[]): void {
  try {
    const fp = getRecentsFilePath();
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    fs.writeFileSync(fp, JSON.stringify(entries, null, 2), "utf8");
  } catch {
    // Ignore disk write failure on read-only environments
  }
  buildAppMenu();
  broadcastRecentFiles(entries);
}

function recordRecentFile(filePath: string, name?: string): RecentFileEntry[] {
  const trimmed = filePath.trim();
  if (!trimmed) return loadRecentFiles();
  const next = upsertRecentFile(
    loadRecentFiles(),
    trimmed,
    name,
    Date.now(),
    MAX_RECENT_FILES,
    IS_WIN
  );
  saveRecentFiles(next);
  try {
    app.addRecentDocument(trimmed);
  } catch {
    // Ignore unsupported OS recent document hook
  }
  return next;
}

function removeMissingRecentFile(filePath: string): RecentFileEntry[] {
  const next = removeRecentFile(loadRecentFiles(), filePath, IS_WIN);
  saveRecentFiles(next);
  return next;
}

function clearRecentFiles(): void {
  saveRecentFiles([]);
  try {
    app.clearRecentDocuments();
  } catch {
    // Ignore unsupported OS clear hook
  }
}

async function readAndConvertPath(
  filePath: string,
  recordRecent = true
): Promise<PageSourceFileResult | null> {
  try {
    const buf = fs.readFileSync(filePath);
    const res = await convertFileToSource({
      name: path.basename(filePath),
      bytes: new Uint8Array(buf),
      filePath,
    });
    if (recordRecent) {
      recordRecentFile(filePath, path.basename(filePath));
    }
    return res;
  } catch {
    return null;
  }
}

async function dispatchExternalFile(filePath: string): Promise<void> {
  if (!filePath || !fs.existsSync(filePath)) return;
  const target = getTargetWindowEntry();
  if (!target) {
    startupPendingPaths.push(filePath);
    if (app.isReady()) {
      createWindow();
    }
    return;
  }
  if (!target.ready) {
    target.pendingItems.push({ kind: "path", filePath });
    return;
  }
  const file = await readAndConvertPath(filePath);
  if (file) {
    target.win.webContents.send("file:opened-external", file);
    if (target.win.isMinimized()) target.win.restore();
    target.win.focus();
  }
}

async function flushWindowPending(entry: WindowEntry): Promise<void> {
  if (!entry.ready || entry.win.isDestroyed()) return;
  while (startupPendingPaths.length > 0) {
    const nextPath = startupPendingPaths.shift();
    if (nextPath && fs.existsSync(nextPath)) {
      const file = await readAndConvertPath(nextPath);
      if (file && !entry.win.isDestroyed()) {
        entry.win.webContents.send("file:opened-external", file);
      }
    }
  }
  while (entry.pendingItems.length > 0) {
    const item = entry.pendingItems.shift();
    if (!item) continue;
    if (item.kind === "file") {
      entry.win.webContents.send("file:opened-external", item.file);
    } else if (fs.existsSync(item.filePath)) {
      const file = await readAndConvertPath(item.filePath);
      if (file && !entry.win.isDestroyed()) {
        entry.win.webContents.send("file:opened-external", file);
      }
    }
  }
}

function sendMenuCommand(cmd: string): void {
  const target = getTargetWindowEntry();
  if (target && target.ready && !target.win.isDestroyed()) {
    target.win.webContents.send("menu:command", cmd);
    return;
  }
  if (cmd === "open" && app.isReady() && windows.size === 0) {
    createWindow();
  }
}

function buildAppMenu(): void {
  const isMac = process.platform === "darwin";
  const recentFiles = loadRecentFiles();
  const recentSubmenu: Electron.MenuItemConstructorOptions[] =
    recentFiles.length > 0
      ? recentFiles.map((entry) => {
          const folder = formatRecentFolder(entry.path);
          return {
            label: folder ? `${entry.name}  —  ${folder}` : entry.name,
            click: () => {
              if (!fs.existsSync(entry.path)) {
                removeMissingRecentFile(entry.path);
                return;
              }
              void dispatchExternalFile(entry.path);
            },
          };
        })
      : [{ label: "No Recent Files", enabled: false }];
  recentSubmenu.push(
    { type: "separator" },
    {
      label: "Clear Recents",
      enabled: recentFiles.length > 0,
      click: () => clearRecentFiles(),
    }
  );

  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: "about" as const },
              {
                label: "Check for Updates…",
                click: () => {
                  checkForUpdates(true).catch(() => {});
                },
              },
              { type: "separator" as const },
              {
                label: "Encompass Settings…",
                accelerator: "CmdOrCtrl+,",
                click: () => sendMenuCommand("encompass-settings"),
              },
              {
                label: "Smart AI Settings…",
                click: () => sendMenuCommand("ai-settings"),
              },
              { type: "separator" as const },
              { role: "services" as const },
              { type: "separator" as const },
              { role: "hide" as const },
              { role: "hideOthers" as const },
              { role: "unhide" as const },
              { type: "separator" as const },
              { role: "quit" as const },
            ],
          },
        ]
      : []),
    {
      label: "File",
      submenu: [
        {
          label: "New Window",
          accelerator: "CmdOrCtrl+N",
          click: () => {
            createWindow();
          },
        },
        {
          label: "Open PDF in New Tab…",
          accelerator: "CmdOrCtrl+O",
          click: () => sendMenuCommand("open"),
        },
        {
          label: "Open Recent",
          submenu: recentSubmenu,
        },
        {
          label: "Browse Encompass eFolder…",
          accelerator: "CmdOrCtrl+E",
          click: () => sendMenuCommand("toggle-encompass"),
        },
        {
          label: "Browse Outlook Email Attachments…",
          accelerator: "CmdOrCtrl+Shift+M",
          click: () => sendMenuCommand("toggle-outlook"),
        },
        { type: "separator" },
        {
          label: "Save",
          accelerator: "CmdOrCtrl+S",
          click: () => sendMenuCommand("save"),
        },
        {
          label: "Save As…",
          accelerator: "CmdOrCtrl+Shift+S",
          click: () => sendMenuCommand("save-as"),
        },
        {
          label: "Save Pages as New PDF…",
          accelerator: "CmdOrCtrl+Shift+X",
          click: () => sendMenuCommand("save-pages"),
        },
        {
          label: "Save to Encompass eFolder…",
          accelerator: "CmdOrCtrl+Alt+S",
          click: () => sendMenuCommand("save-encompass"),
        },
        { type: "separator" },
        {
          label: "Email PDF…",
          click: () => sendMenuCommand("email"),
        },
        {
          label: "Send for E-Sign…",
          accelerator: "CmdOrCtrl+Shift+E",
          click: () => sendMenuCommand("send-esign"),
        },
        {
          label: "Print…",
          accelerator: "CmdOrCtrl+P",
          click: () => sendMenuCommand("print"),
        },
        { type: "separator" },
        {
          label: "Close Tab",
          accelerator: "CmdOrCtrl+W",
          click: () => sendMenuCommand("close-tab"),
        },
        {
          label: "Close Window",
          accelerator: "CmdOrCtrl+Shift+W",
          role: "close",
        },
        ...(isMac ? [] : [{ role: "quit" as const }]),
      ],
    },
    {
      label: "Edit",
      submenu: [
        {
          label: "Undo",
          accelerator: "CmdOrCtrl+Z",
          click: () => sendMenuCommand("undo"),
        },
        {
          label: "Redo",
          accelerator: "CmdOrCtrl+Shift+Z",
          click: () => sendMenuCommand("redo"),
        },
        { type: "separator" },
        {
          label: "Cut",
          accelerator: "CmdOrCtrl+X",
          click: (_menuItem, browserWindow) => {
            const targetWin =
              browserWindow instanceof BrowserWindow
                ? browserWindow
                : BrowserWindow.getFocusedWindow();
            targetWin?.webContents.cut();
            sendMenuCommand("cut-smart");
          },
        },
        {
          label: "Copy",
          accelerator: "CmdOrCtrl+C",
          click: (_menuItem, browserWindow) => {
            const targetWin =
              browserWindow instanceof BrowserWindow
                ? browserWindow
                : BrowserWindow.getFocusedWindow();
            targetWin?.webContents.copy();
            sendMenuCommand("copy-smart");
          },
        },
        {
          label: "Paste",
          accelerator: "CmdOrCtrl+V",
          click: () => sendMenuCommand("paste-smart"),
        },
        { role: "selectAll" },
      ],
    },
    {
      label: "View",
      submenu: [
        {
          label: "Fit to Width (Single-Page Scroll)",
          accelerator: "CmdOrCtrl+9",
          click: () => sendMenuCommand("fit-width"),
        },
        {
          label: "Zoom In",
          accelerator: "CmdOrCtrl+=",
          click: () => sendMenuCommand("zoom-in"),
        },
        {
          label: "Zoom Out",
          accelerator: "CmdOrCtrl+-",
          click: () => sendMenuCommand("zoom-out"),
        },
        { type: "separator" },
        {
          label: "Toggle Page Thumbnails",
          accelerator: "CmdOrCtrl+B",
          click: () => sendMenuCommand("toggle-thumbnails"),
        },
        { type: "separator" },
        { role: "togglefullscreen" },
        ...(isDev ? [{ role: "toggleDevTools" as const }] : []),
      ],
    },
    {
      label: "Tools",
      submenu: [
        {
          label: "Replace Current Page…",
          accelerator: "CmdOrCtrl+R",
          click: () => sendMenuCommand("replace-page"),
        },
        {
          label: "Insert Pages from File…",
          click: () => sendMenuCommand("insert-pages"),
        },
        {
          label: "Assemble From 2nd PDF…",
          click: () => sendMenuCommand("open-assemble"),
        },
        { type: "separator" },
        {
          label: "Clean Up Doc & Remove Blanks…",
          click: () => sendMenuCommand("open-scan-cleanup"),
        },
        {
          label: "Compress Under Target MB…",
          click: () => sendMenuCommand("open-compress"),
        },
        {
          label: "Manage Signatures & Stamps…",
          click: () => sendMenuCommand("open-stamps"),
        },
        { type: "separator" },
        {
          label: "Smart AI Command Bar…",
          accelerator: "CmdOrCtrl+K",
          click: () => sendMenuCommand("open-ai"),
        },
        {
          label: "Run Signature & Initial Audit",
          click: () => sendMenuCommand("ai-signature-audit"),
        },
        {
          label: "Smart AI Settings…",
          click: () => sendMenuCommand("ai-settings"),
        },
      ],
    },
    {
      label: "Window",
      submenu: [
        {
          label: "Next Tab",
          accelerator: "Ctrl+Tab",
          click: () => sendMenuCommand("next-tab"),
        },
        {
          label: "Previous Tab",
          accelerator: "Ctrl+Shift+Tab",
          click: () => sendMenuCommand("prev-tab"),
        },
        { type: "separator" },
        {
          label: "New Window",
          click: () => {
            createWindow();
          },
        },
        { type: "separator" },
        { role: "minimize" },
        { role: "zoom" },
        ...(isMac ? [{ type: "separator" as const }, { role: "front" as const }] : []),
      ],
    },
    {
      label: "Help",
      submenu: [
        {
          label: "Check for Updates…",
          click: () => {
            checkForUpdates(true).catch(() => {});
          },
        },
        {
          label: "View Releases on GitHub",
          click: () => openReleasesPage(),
        },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow(initialFile?: OpenFileResult): BrowserWindow {
  const focused = BrowserWindow.getFocusedWindow();
  let x: number | undefined;
  let y: number | undefined;
  if (focused && !focused.isDestroyed()) {
    const [fx, fy] = focused.getPosition();
    x = fx + 28;
    y = fy + 28;
  }

  const win = new BrowserWindow({
    width: 1340,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    ...(x !== undefined && y !== undefined ? { x, y } : {}),
    title: "Egan PDF",
    icon: path.join(__dirname, "..", "dist", "efg-logo.png"),
    backgroundColor: "#f6f1e8",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  const entry: WindowEntry = {
    win,
    ready: false,
    pendingItems: initialFile ? [{ kind: "file", file: initialFile }] : [],
  };
  const winId = win.id;
  windows.set(winId, entry);
  lastFocusedWindowId = winId;

  if (isDev) {
    win.loadURL(DEV_URL);
  } else {
    win.loadFile(path.join(__dirname, "..", "dist", "index.html"));
  }

  // Keep Chromium visual page zoom locked at 1x so trackpad pinch scales PDF pages crisply instead of the chrome
  win.webContents.on("did-finish-load", () => {
    void win.webContents.setVisualZoomLevelLimits(1, 1);
  });

  // Native right-click Cut / Copy / Paste menu for all inputs & text selections
  win.webContents.on("context-menu", (_event, params) => {
    const items: Electron.MenuItemConstructorOptions[] = [];
    if (params.isEditable) {
      items.push(
        { role: "cut", enabled: params.editFlags.canCut },
        { role: "copy", enabled: params.editFlags.canCopy },
        { role: "paste", enabled: params.editFlags.canPaste },
        { type: "separator" },
        { role: "selectAll", enabled: params.editFlags.canSelectAll }
      );
    } else {
      const hasSelection = Boolean(params.selectionText && params.selectionText.trim());
      const ctxState = windowCopyCutState.get(winId) ?? { canCopy: false, canCut: false };
      items.push(
        {
          label: "Cut",
          enabled: ctxState.canCut,
          click: () => {
            win.webContents.cut();
            sendMenuCommand("cut-smart");
          },
        },
        {
          label: "Copy",
          enabled: hasSelection || ctxState.canCopy,
          click: () => {
            if (hasSelection) {
              clipboard.writeText(params.selectionText);
            }
            win.webContents.copy();
            sendMenuCommand("copy-smart");
          },
        },
        { type: "separator" },
        {
          label: "Paste onto Page",
          click: () => sendMenuCommand("paste-onto-page"),
        }
      );
    }
    if (items.length > 0) {
      Menu.buildFromTemplate(items).popup({ window: win });
    }
  });

  // Open external web links in the default system browser (HTTP/HTTPS only)
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });

  win.webContents.on("will-navigate", (event, targetUrl) => {
    const allowedDev = isDev && targetUrl.startsWith(DEV_URL);
    const allowedProd = !isDev && targetUrl.startsWith("file://");
    if (!allowedDev && !allowedProd) {
      event.preventDefault();
    }
  });

  win.on("focus", () => {
    lastFocusedWindowId = winId;
  });

  win.on("closed", () => {
    void aiLiveManager.stop(winId);
    windows.delete(winId);
    windowCopyCutState.delete(winId);
    if (lastFocusedWindowId === winId) {
      const remaining = Array.from(windows.keys());
      lastFocusedWindowId = remaining.length > 0 ? remaining[remaining.length - 1] : null;
    }
  });

  return win;
}

function focusOrCreateWindow(): void {
  const target = getTargetWindowEntry();
  if (target && !target.win.isDestroyed()) {
    if (target.win.isMinimized()) target.win.restore();
    target.win.focus();
    return;
  }
  if (app.isReady()) {
    createWindow();
  }
}

try {
  if (process.defaultApp && process.argv.length >= 2) {
    app.setAsDefaultProtocolClient("eganpdf", process.execPath, [path.resolve(process.argv[1])]);
  } else {
    app.setAsDefaultProtocolClient("eganpdf");
  }
} catch {
  // Ignore protocol registration errors in restricted environments
}

// Capture macOS double-click file launches even before ready
app.on("open-file", (event, filePath) => {
  event.preventDefault();
  if (classifyFileExtension(filePath) !== "unsupported") {
    void dispatchExternalFile(filePath);
  }
});

// Capture eganpdf:// links (e.g. launched from The Hub)
app.on("open-url", (event) => {
  event.preventDefault();
  focusOrCreateWindow();
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    const files = extractSupportedPathsFromArgv(argv);
    for (const filePath of files) {
      void dispatchExternalFile(filePath);
    }
    focusOrCreateWindow();
  });

  app.whenReady().then(() => {
    for (const filePath of extractSupportedPathsFromArgv(process.argv)) {
      startupPendingPaths.push(filePath);
    }

    session.defaultSession.setPermissionCheckHandler((_webContents, permission) => {
      if (permission === "media") {
        return process.platform !== "darwin" || systemPreferences.getMediaAccessStatus("microphone") === "granted";
      }
      return false;
    });

    session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
      if (permission === "media") {
        if (process.platform === "darwin") {
          const status = systemPreferences.getMediaAccessStatus("microphone");
          if (status === "granted") {
            callback(true);
            return;
          }
          if (status === "denied" || status === "restricted") {
            callback(false);
            return;
          }
          void systemPreferences.askForMediaAccess("microphone").then(callback).catch(() => callback(false));
          return;
        }
        callback(true);
        return;
      }
      callback(false);
    });

    buildAppMenu();
    registerIpcHandlers();
    createWindow();
    initAutoUpdater(() => BrowserWindow.getAllWindows());

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
    });
  });
}

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("before-quit", () => {
  void aiLiveManager.stopAll();
});

function getStampsFilePath(): string {
  return path.join(app.getPath("userData"), "stamps.json");
}

function writeTempPrintPdf(filename: string, bytes: Uint8Array): string {
  const dir = path.join(os.tmpdir(), "egan-pdf-print");
  fs.mkdirSync(dir, { recursive: true });
  const cutoff = Date.now() - 60 * 60 * 1000;
  try {
    for (const entry of fs.readdirSync(dir)) {
      const full = path.join(dir, entry);
      const stat = fs.statSync(full);
      if (stat.isFile() && stat.mtimeMs < cutoff) {
        fs.unlinkSync(full);
      }
    }
  } catch {
    // Ignore stale print cleanup errors
  }
  const stem =
    path
      .basename(filename || "document.pdf")
      .replace(/\.pdf$/i, "")
      .replace(/[^a-zA-Z0-9._ -]/g, "_")
      .trim() || "document";
  const target = path.join(dir, `${stem}_${Date.now()}.pdf`);
  fs.writeFileSync(target, Buffer.from(bytes));
  return target;
}

function sanitizeSaveDialogFilename(rawName: string): string {
  const withoutPdf = path.basename(rawName || "document.pdf").replace(/\.pdf$/i, "");
  const cleaned = withoutPdf
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f/\\?%*:|"<>]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/^[.\s-]+|[.\s-]+$/g, "")
    .trim();
  const safeStem = (cleaned || "document").slice(0, 160).replace(/[.\s-]+$/g, "") || "document";
  return `${safeStem}.pdf`;
}

function registerIpcHandlers(): void {
  ipcMain.on("app:renderer-ready", (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return;
    const entry = windows.get(win.id);
    if (!entry) return;
    entry.ready = true;
    void flushWindowPending(entry);
  });

  ipcMain.handle("clipboard:read-text", () => clipboard.readText());

  ipcMain.handle("clipboard:read-payload", () => {
    const text = clipboard.readText();
    const img = clipboard.readImage();
    if (img && !img.isEmpty()) {
      const size = img.getSize();
      return {
        text,
        imageDataUrl: img.toDataURL(),
        imageWidth: size.width,
        imageHeight: size.height,
      };
    }
    return { text };
  });

  ipcMain.handle("clipboard:write-text", (_event, text: string) => {
    clipboard.writeText(typeof text === "string" ? text : "");
  });

  ipcMain.handle("clipboard:paste-native", (event) => {
    const targetWin = BrowserWindow.fromWebContents(event.sender);
    targetWin?.webContents.paste();
  });

  ipcMain.on(
    "clipboard:set-context-state",
    (event, state: { canCopy?: boolean; canCut?: boolean }) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!win) return;
      windowCopyCutState.set(win.id, {
        canCopy: Boolean(state?.canCopy),
        canCut: Boolean(state?.canCut),
      });
    }
  );

  ipcMain.handle("window:open-new", (_event, initialFile?: OpenFileResult) => {
    createWindow(initialFile);
  });

  ipcMain.handle("shell:open-external", async (_event, rawUrl: string) => {
    if (typeof rawUrl !== "string") {
      return { ok: false, error: "Invalid link address." };
    }
    const cleaned = rawUrl.replace(/[\r\n\0]+/g, "").trim();
    try {
      const parsed = new URL(cleaned);
      const proto = parsed.protocol.toLowerCase();
      if (proto !== "https:" && proto !== "http:" && proto !== "mailto:" && proto !== "tel:") {
        return { ok: false, error: "Blocked unsafe link protocol." };
      }
      await shell.openExternal(parsed.href);
      return { ok: true };
    } catch {
      return { ok: false, error: "Could not open link address." };
    }
  });

  ipcMain.on("window:close-current", (event) => {
    BrowserWindow.fromWebContents(event.sender)?.close();
  });

  ipcMain.handle("print:get-printers", async (event) => {
    try {
      const raw = await event.sender.getPrintersAsync();
      return {
        ok: true,
        platform: process.platform,
        printers: raw.map((p) => ({
          name: p.name,
          displayName: p.displayName || p.name,
          isDefault: Boolean(p.isDefault),
          description: p.description || "",
        })),
      };
    } catch (err) {
      return {
        ok: false,
        platform: process.platform,
        printers: [],
        error: err instanceof Error ? err.message : String(err),
      };
    }
  });

  ipcMain.handle("print:pdf-direct", async (event, payload: PrintPdfDirectPayload) => {
    try {
      const tempPath = writeTempPrintPdf(payload.filename || "document.pdf", payload.bytes);

      if (payload.openInSystemViewer) {
        if (process.platform === "darwin") {
          await new Promise<void>((resolve, reject) => {
            execFile("open", ["-a", "Preview", tempPath], { timeout: 10_000 }, (err) => {
              if (!err) {
                resolve();
                return;
              }
              void shell.openPath(tempPath).then((openErr) => {
                if (openErr) reject(new Error(openErr));
                else resolve();
              });
            });
          });
          return {
            ok: true,
            message: "Opened selected pages in Preview — press ⌘P to print.",
          };
        }
        const errMsg = await shell.openPath(tempPath);
        return errMsg
          ? { ok: false, error: errMsg }
          : { ok: true, message: "Opened selected pages in your PDF viewer." };
      }

      if (process.platform === "darwin") {
        const installed = await event.sender.getPrintersAsync();
        const requested = String(payload.printerName || "").trim();
        const target = requested
          ? installed.find((p) => p.name === requested)
          : installed.find((p) => p.isDefault) ?? installed[0];

        if (!target) {
          return {
            ok: false,
            error: requested
              ? `Printer "${requested}" was not found.`
              : "No printer is configured on this Mac. Click Open in Preview to print or save as PDF.",
          };
        }

        const copies = Math.max(1, Math.min(99, Math.round(Number(payload.copies || 1))));
        const safeTitle = (
          path
            .basename(payload.filename || "Egan PDF Document")
            .replace(/[^\w .-]/g, "_")
            .replace(/^-+/, "")
            .trim() || "Egan PDF Document"
        ).slice(0, 80);

        const args: string[] = [
          "-d",
          target.name,
          "-n",
          String(copies),
          "-t",
          safeTitle,
          "-o",
          "fit-to-page",
        ];

        if (payload.duplex === "long-edge") {
          args.push("-o", "sides=two-sided-long-edge");
        } else if (payload.duplex === "short-edge") {
          args.push("-o", "sides=two-sided-short-edge");
        } else if (payload.duplex === "simplex") {
          args.push("-o", "sides=one-sided");
        }

        if (payload.color === false) {
          args.push("-o", "ColorModel=Gray");
        }

        args.push("--", tempPath);

        await new Promise<void>((resolve, reject) => {
          execFile("/usr/bin/lp", args, { timeout: 20_000 }, (err, _stdout, stderr) => {
            if (err) {
              reject(new Error((stderr || "").trim() || err.message));
              return;
            }
            resolve();
          });
        });

        return {
          ok: true,
          message: `Sent to ${target.displayName || target.name}`,
        };
      }

      return { ok: false, fallbackToWindowPrint: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  });

  ipcMain.handle(
    "window:print",
    async (
      event,
      options?: PrintWindowOptions
    ): Promise<{ ok: boolean; canceled?: boolean; error?: string }> => {
      if (event.sender.isDestroyed()) {
        return { ok: false, error: "Window closed before printing." };
      }
      const duplexMode =
        options?.duplex === "long-edge"
          ? ("longEdge" as const)
          : options?.duplex === "short-edge"
            ? ("shortEdge" as const)
            : options?.duplex === "simplex"
              ? ("simplex" as const)
              : undefined;
      return await new Promise((resolve) => {
        event.sender.print(
          {
            silent: Boolean(options?.silent),
            printBackground: true,
            ...(options?.deviceName ? { deviceName: options.deviceName } : {}),
            ...(options?.copies
              ? { copies: Math.max(1, Math.min(99, Math.round(options.copies))) }
              : {}),
            ...(typeof options?.color === "boolean" ? { color: options.color } : {}),
            ...(duplexMode ? { duplexMode } : {}),
          },
          (success, failureReason) => {
            if (success) {
              resolve({ ok: true });
              return;
            }
            const reason = String(failureReason || "");
            if (/cancel/i.test(reason)) {
              resolve({ ok: true, canceled: true });
              return;
            }
            resolve({ ok: false, error: reason || "Print failed." });
          }
        );
      });
    }
  );

  const supportedFilters: Electron.FileFilter[] = [
    { name: "All Supported Documents & Photos", extensions: [...SUPPORTED_EXTENSIONS] },
    { name: "PDF Documents", extensions: ["pdf"] },
    { name: "Word & Text Documents", extensions: ["docx", "doc", "rtf", "txt"] },
    {
      name: "Photos & Scans",
      extensions: ["heic", "heif", "jpg", "jpeg", "png", "webp", "tif", "tiff", "bmp", "gif"],
    },
  ];

  ipcMain.handle("file:open-dialog", async (event, multi: boolean) => {
    const parentWin = BrowserWindow.fromWebContents(event.sender);
    const options: Electron.OpenDialogOptions = {
      title: "Open Document or Photo",
      properties: multi ? ["openFile", "multiSelections"] : ["openFile"],
      filters: supportedFilters,
    };
    const res = parentWin
      ? await dialog.showOpenDialog(parentWin, options)
      : await dialog.showOpenDialog(options);
    if (res.canceled || res.filePaths.length === 0) return [];
    const results: PageSourceFileResult[] = [];
    for (const fp of res.filePaths) {
      const converted = await readAndConvertPath(fp, true);
      if (converted) results.push(converted);
    }
    return results;
  });

  ipcMain.handle("file:open-page-source-dialog", async (event, multi: boolean) => {
    const parentWin = BrowserWindow.fromWebContents(event.sender);
    const options: Electron.OpenDialogOptions = {
      title: "Select PDF, Word Doc, or Photo",
      properties: multi ? ["openFile", "multiSelections"] : ["openFile"],
      filters: supportedFilters,
    };
    const res = parentWin
      ? await dialog.showOpenDialog(parentWin, options)
      : await dialog.showOpenDialog(options);
    if (res.canceled || res.filePaths.length === 0) return [];
    const results: PageSourceFileResult[] = [];
    for (const fp of res.filePaths) {
      const converted = await readAndConvertPath(fp, false);
      if (converted) results.push(converted);
    }
    return results;
  });

  ipcMain.handle(
    "file:convert-bytes",
    async (_event, payload: { name: string; bytes: Uint8Array }) => {
      try {
        const file = await convertFileToSource({
          name: payload.name,
          bytes: payload.bytes,
        });
        return { ok: true, file };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  );

  ipcMain.handle("file:read-path", async (_event, filePath: string): Promise<PageSourceFileResult | null> => {
    if (!filePath || typeof filePath !== "string" || classifyFileExtension(filePath) === "unsupported") {
      return null;
    }
    if (!fs.existsSync(filePath)) return null;
    return await readAndConvertPath(filePath);
  });

  ipcMain.handle(
    "file:save",
    async (
      event,
      payload: { filePath: string | null; bytes: Uint8Array; suggestedName?: string }
    ) => {
      try {
        let targetPath = payload.filePath;
        if (!targetPath) {
          const parentWin = BrowserWindow.fromWebContents(event.sender);
          const safeSuggested = sanitizeSaveDialogFilename(payload.suggestedName || "document.pdf");
          const options: Electron.SaveDialogOptions = {
            title: "Save PDF",
            defaultPath: safeSuggested,
            filters: [{ name: "PDF Documents", extensions: ["pdf"] }],
          };
          const dlg = parentWin
            ? await dialog.showSaveDialog(parentWin, options)
            : await dialog.showSaveDialog(options);
          if (dlg.canceled || !dlg.filePath) return { ok: false, canceled: true };
          targetPath = dlg.filePath;
        }
        fs.writeFileSync(targetPath, Buffer.from(payload.bytes));
        recordRecentFile(targetPath, path.basename(targetPath));
        return { ok: true, path: targetPath, name: path.basename(targetPath) };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  );

  ipcMain.handle(
    "file:save-as",
    async (event, payload: { bytes: Uint8Array; suggestedName?: string }) => {
      try {
        const parentWin = BrowserWindow.fromWebContents(event.sender);
        const safeSuggested = sanitizeSaveDialogFilename(payload.suggestedName || "document.pdf");
        const options: Electron.SaveDialogOptions = {
          title: "Save PDF As",
          defaultPath: safeSuggested,
          filters: [{ name: "PDF Documents", extensions: ["pdf"] }],
        };
        const dlg = parentWin
          ? await dialog.showSaveDialog(parentWin, options)
          : await dialog.showSaveDialog(options);
        if (dlg.canceled || !dlg.filePath) return { ok: false, canceled: true };
        fs.writeFileSync(dlg.filePath, Buffer.from(payload.bytes));
        recordRecentFile(dlg.filePath, path.basename(dlg.filePath));
        return { ok: true, path: dlg.filePath, name: path.basename(dlg.filePath) };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  );

  ipcMain.handle(
    "file:save-multiple",
    async (event, files: Array<{ name: string; bytes: Uint8Array }>) => {
      try {
        const parentWin = BrowserWindow.fromWebContents(event.sender);
        const options: Electron.OpenDialogOptions = {
          title: "Choose Output Folder for Split PDFs",
          properties: ["openDirectory", "createDirectory"],
        };
        const dlg = parentWin
          ? await dialog.showOpenDialog(parentWin, options)
          : await dialog.showOpenDialog(options);
        if (dlg.canceled || dlg.filePaths.length === 0) {
          return { ok: false, canceled: true };
        }
        const folder = dlg.filePaths[0];
        let count = 0;
        for (const item of files) {
          const safeName = path.basename(item.name).replace(/[/\\?%*:|"<>]/g, "-");
          fs.writeFileSync(path.join(folder, safeName), Buffer.from(item.bytes));
          count += 1;
        }
        shell.openPath(folder);
        return { ok: true, folderPath: folder, count };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  );

  ipcMain.handle(
    "file:email-pdf",
    async (_event, payload: { filename: string; bytes: Uint8Array }) => {
      const stem = path.basename(payload.filename || "document.pdf").replace(/\.pdf$/i, "");
      return createOutlookDraft({
        to: [],
        subject: stem,
        body: "",
        filename: payload.filename,
        bytes: payload.bytes,
        target: "auto",
      });
    }
  );

  ipcMain.handle("stamps:load", async (): Promise<SavedStamp[]> => {
    try {
      const fp = getStampsFilePath();
      if (!fs.existsSync(fp)) return [];
      return JSON.parse(fs.readFileSync(fp, "utf8")) as SavedStamp[];
    } catch {
      return [];
    }
  });

  ipcMain.handle("stamps:save", async (_event, stamps: SavedStamp[]): Promise<boolean> => {
    try {
      const fp = getStampsFilePath();
      fs.mkdirSync(path.dirname(fp), { recursive: true });
      fs.writeFileSync(fp, JSON.stringify(stamps, null, 2), "utf8");
      return true;
    } catch {
      return false;
    }
  });

  // Recent files IPC handlers
  ipcMain.handle("recents:list", async () => loadRecentFiles());

  ipcMain.handle(
    "recents:add",
    async (_event, payload: { filePath: string; name?: string }) =>
      recordRecentFile(payload.filePath || "", payload.name)
  );

  ipcMain.handle("recents:open", async (_event, filePath: string) => {
    if (!filePath || !fs.existsSync(filePath)) {
      removeMissingRecentFile(filePath || "");
      return {
        ok: false,
        missing: true,
        error: `Could not find "${path.basename(filePath || "file")}" — it may have been moved or deleted.`,
      };
    }
    const file = await readAndConvertPath(filePath, true);
    if (!file) {
      return {
        ok: false,
        error: `Could not open "${path.basename(filePath)}".`,
      };
    }
    return { ok: true, file };
  });

  ipcMain.handle("recents:clear", async () => {
    clearRecentFiles();
    return true;
  });

  // Encompass IPC handlers (decrypt Keychain/safeStorage lazily on first real use)
  const ensureEncompassCredentialsLoaded = (): EncompassCredentials | null => {
    const current = encompassClient.getCredentials();
    if (current) return current;
    const stored = loadStoredEncompassCredentials();
    if (stored) {
      encompassClient.setCredentials(stored);
    }
    return stored;
  };

  ipcMain.handle("encompass:get-status", async () => {
    const creds = encompassClient.getCredentials();
    if (creds) {
      return {
        configured: Boolean(creds.clientId && creds.clientSecret && creds.instanceId),
        instanceId: creds.instanceId,
        username: creds.username,
        hasPassword: Boolean(creds.password),
      };
    }
    return loadEncompassPublicMeta();
  });

  ipcMain.handle("encompass:save-credentials", async (_event, creds: EncompassCredentials) => {
    const saved = saveStoredEncompassCredentials(creds);
    if (!saved.ok) return saved;
    encompassClient.setCredentials(creds);
    return { ok: true };
  });

  ipcMain.handle("encompass:clear-credentials", async () => {
    encompassClient.setCredentials(null);
    return clearStoredEncompassCredentials();
  });

  ipcMain.handle("encompass:test", async () => {
    ensureEncompassCredentialsLoaded();
    return encompassClient.testConnection();
  });
  ipcMain.handle("encompass:list-folders", async () => {
    ensureEncompassCredentialsLoaded();
    return encompassClient.listFolders();
  });
  ipcMain.handle("encompass:search-pipeline", async (_event, params) => {
    ensureEncompassCredentialsLoaded();
    return encompassClient.searchPipeline(params ?? {});
  });
  ipcMain.handle("encompass:list-efolder", async (_event, loanGuid: string) => {
    ensureEncompassCredentialsLoaded();
    return encompassClient.listEfolder(loanGuid);
  });
  ipcMain.handle(
    "encompass:download-attachment",
    async (_event, args: { loanGuid: string; attachmentId: string }) => {
      ensureEncompassCredentialsLoaded();
      return encompassClient.downloadAttachment(args.loanGuid, args.attachmentId);
    }
  );
  ipcMain.handle("encompass:upload-attachment", async (_event, payload: EncompassUploadPayload) => {
    ensureEncompassCredentialsLoaded();
    return encompassClient.uploadAttachment(payload);
  });

  // Auto-updater IPC handlers
  ipcMain.handle("updater:get-status", async () => getUpdateStatus());
  ipcMain.handle("updater:check", async (_event, manual = true) => checkForUpdates(Boolean(manual)));
  ipcMain.handle("updater:download", async () => downloadUpdate());
  ipcMain.handle("updater:install", async () => installUpdate());
  ipcMain.handle("updater:open-releases", async () => openReleasesPage());

  // Smart AI IPC handlers
  ipcMain.handle("ai:get-status", async () => getAiStatus());

  ipcMain.handle(
    "ai:save-settings",
    async (_event, payload: { apiKey?: string; settings: AiSettings }) => {
      if (typeof payload.apiKey === "string" && payload.apiKey.trim()) {
        const keyRes = saveStoredGeminiApiKey(payload.apiKey);
        if (!keyRes.ok) {
          return { ok: false, error: keyRes.error || "Could not save API key." };
        }
      }
      saveAiSettings(payload.settings);
      return { ok: true, status: getAiStatus() };
    }
  );

  ipcMain.handle("ai:clear-api-key", async () => {
    clearStoredGeminiApiKey();
    await aiLiveManager.stopAll();
    return { ok: true, status: getAiStatus() };
  });

  ipcMain.handle("ai:pick-search-folder", async (event) => {
    const parentWin = BrowserWindow.fromWebContents(event.sender);
    const options: Electron.OpenDialogOptions = {
      title: "Approve Local Folder for Read-Only AI Search",
      properties: ["openDirectory"],
    };
    const dlg = parentWin
      ? await dialog.showOpenDialog(parentWin, options)
      : await dialog.showOpenDialog(options);
    if (dlg.canceled || dlg.filePaths.length === 0) return null;
    return dlg.filePaths[0];
  });

  ipcMain.handle("ai:test-connection", async (_event, candidateApiKey?: string) =>
    testGeminiConnection(candidateApiKey)
  );

  ipcMain.handle(
    "ai:run-signature-audit",
    async (
      _event,
      payload: {
        bytes: Uint8Array;
        documentName: string;
        totalPages: number;
        thorough?: boolean;
      }
    ) => runSignatureAudit(payload)
  );

  ipcMain.handle(
    "ai:run-command",
    async (
      _event,
      payload: {
        prompt: string;
        history: AiCommandMessage[];
        docContext: AiDocumentContext;
        pdfBytes?: Uint8Array;
      }
    ) => runAiCommand(payload)
  );

  ipcMain.handle(
    "ai:analyze-document",
    async (
      _event,
      payload: {
        bytes: Uint8Array;
        documentName: string;
        totalPages: number;
        currentPage: number;
        question: string;
        pageNumbers?: number[];
      }
    ) => analyzeDocumentWithAi(payload)
  );

  ipcMain.handle(
    "ai:classify-efolder",
    async (
      _event,
      payload: {
        documentName: string;
        textPreview?: string;
        pdfBytes?: Uint8Array;
        documents: Array<{
          id: string;
          title: string;
          applicationName?: string;
          status?: string;
          attachmentCount?: number;
        }>;
      }
    ) => classifyDocumentForEfolder(payload)
  );

  ipcMain.handle("ai:search-local-files", async (_event, query: string) =>
    searchLocalFilesWithAi(query)
  );

  ipcMain.handle("ai:check-mic-permission", async () => {
    if (process.platform !== "darwin") {
      return { ok: true, status: "granted" };
    }
    const status = systemPreferences.getMediaAccessStatus("microphone");
    if (status === "granted") {
      return { ok: true, status };
    }
    if (status === "denied" || status === "restricted") {
      return {
        ok: false,
        status,
        error:
          "Microphone access is turned off for Egan PDF in System Settings → Privacy & Security → Microphone. Enable it there, or type in the AI bar instead.",
      };
    }
    try {
      const allowed = await systemPreferences.askForMediaAccess("microphone");
      return allowed
        ? { ok: true, status: "granted" }
        : {
            ok: false,
            status: "denied",
            error:
              "Microphone permission was declined. You can still type or run Signature Audits in the AI bar.",
          };
    } catch (err) {
      return {
        ok: false,
        status,
        error: err instanceof Error ? err.message : "Could not check microphone access.",
      };
    }
  });

  ipcMain.handle("ai:live-start", async (event, docContext: AiDocumentContext) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return { ok: false, error: "Window not found." };
    return aiLiveManager.start(win, docContext);
  });

  ipcMain.on("ai:live-audio", (event, base64Pcm16k: string) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) aiLiveManager.sendAudio(win.id, base64Pcm16k);
  });

  ipcMain.on("ai:live-text", (event, text: string) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) aiLiveManager.sendText(win.id, text);
  });

  ipcMain.on(
    "ai:live-tool-results",
    (
      event,
      results: Array<{ id: string; name: string; response: Record<string, unknown> }>
    ) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (win) aiLiveManager.sendToolResults(win.id, results);
    }
  );

  ipcMain.handle("ai:live-stop", async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) await aiLiveManager.stop(win.id);
  });

  // Microsoft 365 Outlook IPC handlers
  ipcMain.handle("outlook:get-status", async () => getOutlookStatus());

  ipcMain.handle(
    "outlook:sign-in",
    async (_event, overrides?: { tenantId?: string; clientId?: string }) =>
      signInWithMicrosoft(overrides)
  );

  ipcMain.handle("outlook:sign-out", async () => {
    clearOutlookTokens();
    return getOutlookStatus();
  });

  ipcMain.handle("outlook:search-attachments", async (_event, query: string) =>
    searchOutlookAttachments(query || "")
  );

  ipcMain.handle(
    "outlook:download-attachment",
    async (_event, args: { messageId: string; attachmentId: string; filename: string }) =>
      downloadOutlookAttachment(args.messageId, args.attachmentId, args.filename)
  );

  ipcMain.handle("outlook:create-draft", async (_event, payload: OutlookDraftPayload) =>
    createOutlookDraft(payload)
  );

  ipcMain.handle(
    "outlook:draft-with-ai",
    async (
      _event,
      payload: { instructions: string; documentName?: string; currentSummary?: string }
    ) => draftEmailWithAi(payload)
  );

  // DocuEgan E-Sign Studio window & PDF preloading bridge
  ipcMain.handle("esign:consume-pending-pdf", (event) => {
    if (!esignWindow || esignWindow.isDestroyed()) return null;
    if (event.sender !== esignWindow.webContents) return null;
    if (!event.sender.getURL().startsWith(HUB_ESIGN_URL)) return null;
    const payload = pendingEsignPdf;
    pendingEsignPdf = null;
    return payload;
  });

  ipcMain.handle(
    "esign:open-studio",
    async (
      _event,
      payload?: { filename: string; bytes: Uint8Array } | null
    ): Promise<{ ok: boolean; error?: string }> => {
      try {
        if (payload?.bytes && payload.bytes.byteLength > 0) {
          pendingEsignPdf = {
            filename: path.basename(payload.filename || "Document.pdf") || "Document.pdf",
            bytes: new Uint8Array(Buffer.from(payload.bytes)),
          };
        }

        if (esignWindow && !esignWindow.isDestroyed()) {
          if (esignWindow.isMinimized()) esignWindow.restore();
          esignWindow.focus();
          if (esignWindow.webContents.getURL().startsWith(HUB_ESIGN_URL) && pendingEsignPdf) {
            const toSend = pendingEsignPdf;
            pendingEsignPdf = null;
            esignWindow.webContents.send("esign:pdf-ready", toSend);
          } else {
            void esignWindow.loadURL(HUB_ESIGN_URL);
          }
          return { ok: true };
        }

        const win = new BrowserWindow({
          width: 1340,
          height: 880,
          minWidth: 960,
          minHeight: 680,
          title: "DocuEgan E-Sign Studio",
          backgroundColor: "#f6f1e8",
          webPreferences: {
            partition: "persist:egan-hub",
            preload: path.join(__dirname, "preloadEsign.js"),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
          },
        });
        esignWindow = win;

        win.webContents.setWindowOpenHandler(({ url }) => {
          if (/^https:\/\//i.test(url)) {
            void shell.openExternal(url);
          }
          return { action: "deny" };
        });

        win.webContents.on("will-navigate", (event, targetUrl) => {
          if (targetUrl.startsWith(HUB_ESIGN_ORIGIN)) return;
          event.preventDefault();
          if (/^https:\/\//i.test(targetUrl)) {
            void shell.openExternal(targetUrl);
          }
        });

        win.on("closed", () => {
          if (esignWindow === win) {
            esignWindow = null;
            pendingEsignPdf = null;
          }
        });

        await win.loadURL(HUB_ESIGN_URL);
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : "Could not open DocuEgan E-Sign Studio.",
        };
      }
    }
  );
}
