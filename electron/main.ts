import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from "electron";
import { EncompassApiClient } from "./encompassClient";
import {
  clearStoredEncompassCredentials,
  loadStoredEncompassCredentials,
  saveStoredEncompassCredentials,
} from "./encompassStore";
import {
  checkForUpdates,
  downloadUpdate,
  getUpdateStatus,
  initAutoUpdater,
  installUpdate,
  openReleasesPage,
} from "./updater";
import type {
  EncompassCredentials,
  EncompassUploadPayload,
  OpenFileResult,
  PageSourceFileResult,
  SavedStamp,
} from "./types";

const isDev = Boolean(process.env.VITE_DEV_SERVER_URL) || !app.isPackaged;
const DEV_URL = process.env.VITE_DEV_SERVER_URL || "http://127.0.0.1:5176";

let mainWindow: BrowserWindow | null = null;
let rendererReady = false;
const pendingFilePaths: string[] = [];

const encompassClient = new EncompassApiClient();

function extractPdfPathsFromArgv(argv: string[]): string[] {
  return argv.filter((arg) => {
    if (!arg || arg.startsWith("-")) return false;
    return arg.toLowerCase().endsWith(".pdf") && fs.existsSync(arg);
  });
}

function readOpenFile(filePath: string): OpenFileResult | null {
  try {
    const buf = fs.readFileSync(filePath);
    return {
      name: path.basename(filePath),
      path: filePath,
      bytes: new Uint8Array(buf),
    };
  } catch {
    return null;
  }
}

function detectMimeAndKind(filePath: string): { kind: "pdf" | "image"; mimeType: string } | null {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".pdf") return { kind: "pdf", mimeType: "application/pdf" };
  if (ext === ".png") return { kind: "image", mimeType: "image/png" };
  if (ext === ".jpg" || ext === ".jpeg") return { kind: "image", mimeType: "image/jpeg" };
  if (ext === ".webp") return { kind: "image", mimeType: "image/webp" };
  return null;
}

function dispatchExternalFile(filePath: string): void {
  if (!filePath || !fs.existsSync(filePath)) return;
  if (!mainWindow) {
    pendingFilePaths.push(filePath);
    if (app.isReady()) {
      createWindow();
    }
    return;
  }
  if (!rendererReady) {
    pendingFilePaths.push(filePath);
    return;
  }
  const file = readOpenFile(filePath);
  if (file) {
    mainWindow.webContents.send("file:opened-external", file);
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
}

function flushPendingFiles(): void {
  while (pendingFilePaths.length > 0) {
    const nextPath = pendingFilePaths.shift();
    if (nextPath) {
      dispatchExternalFile(nextPath);
    }
  }
}

function sendMenuCommand(cmd: string): void {
  if (mainWindow && rendererReady) {
    mainWindow.webContents.send("menu:command", cmd);
  }
}

function buildAppMenu(): void {
  const isMac = process.platform === "darwin";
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
          label: "Open PDF…",
          accelerator: "CmdOrCtrl+O",
          click: () => sendMenuCommand("open"),
        },
        {
          label: "Browse Encompass eFolder…",
          accelerator: "CmdOrCtrl+E",
          click: () => sendMenuCommand("toggle-encompass"),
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
          label: "Save to Encompass eFolder…",
          accelerator: "CmdOrCtrl+Alt+S",
          click: () => sendMenuCommand("save-encompass"),
        },
        { type: "separator" },
        {
          label: "Email PDF…",
          click: () => sendMenuCommand("email"),
        },
        { type: "separator" },
        isMac ? { role: "close" } : { role: "quit" },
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
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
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
          label: "Clean Scan & Remove Blanks…",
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

function createWindow(): void {
  rendererReady = false;
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 920,
    minHeight: 640,
    title: "Egan PDF",
    backgroundColor: "#020617",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (isDev) {
    mainWindow.loadURL(DEV_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, "..", "dist", "index.html"));
  }

  mainWindow.on("closed", () => {
    mainWindow = null;
    rendererReady = false;
  });
}

// Capture macOS double-click PDF launches even before ready
app.on("open-file", (event, filePath) => {
  event.preventDefault();
  if (filePath.toLowerCase().endsWith(".pdf")) {
    dispatchExternalFile(filePath);
  }
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    const pdfs = extractPdfPathsFromArgv(argv);
    for (const pdfPath of pdfs) {
      dispatchExternalFile(pdfPath);
    }
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    const storedCreds = loadStoredEncompassCredentials();
    if (storedCreds) {
      encompassClient.setCredentials(storedCreds);
    }

    for (const pdfPath of extractPdfPathsFromArgv(process.argv)) {
      pendingFilePaths.push(pdfPath);
    }

    buildAppMenu();
    registerIpcHandlers();
    createWindow();
    initAutoUpdater(() => mainWindow);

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

function getStampsFilePath(): string {
  return path.join(app.getPath("userData"), "stamps.json");
}

function registerIpcHandlers(): void {
  ipcMain.on("app:renderer-ready", () => {
    rendererReady = true;
    flushPendingFiles();
  });

  ipcMain.handle("file:open-dialog", async (_event, multi: boolean) => {
    const res = await dialog.showOpenDialog({
      title: "Open PDF",
      properties: multi ? ["openFile", "multiSelections"] : ["openFile"],
      filters: [{ name: "PDF Documents", extensions: ["pdf"] }],
    });
    if (res.canceled || res.filePaths.length === 0) return [];
    const results: OpenFileResult[] = [];
    for (const fp of res.filePaths) {
      const f = readOpenFile(fp);
      if (f) results.push(f);
    }
    return results;
  });

  ipcMain.handle("file:open-page-source-dialog", async (_event, multi: boolean) => {
    const res = await dialog.showOpenDialog({
      title: "Select PDF or Scanned Image",
      properties: multi ? ["openFile", "multiSelections"] : ["openFile"],
      filters: [
        { name: "PDF & Images", extensions: ["pdf", "png", "jpg", "jpeg", "webp"] },
        { name: "PDF Documents", extensions: ["pdf"] },
        { name: "Images", extensions: ["png", "jpg", "jpeg", "webp"] },
      ],
    });
    if (res.canceled || res.filePaths.length === 0) return [];
    const results: PageSourceFileResult[] = [];
    for (const fp of res.filePaths) {
      const meta = detectMimeAndKind(fp);
      if (!meta) continue;
      try {
        const buf = fs.readFileSync(fp);
        results.push({
          name: path.basename(fp),
          path: fp,
          kind: meta.kind,
          mimeType: meta.mimeType,
          bytes: new Uint8Array(buf),
        });
      } catch {
        // skip unreadable file
      }
    }
    return results;
  });

  ipcMain.handle("file:read-path", async (_event, filePath: string): Promise<PageSourceFileResult | null> => {
    if (!filePath || !fs.existsSync(filePath)) return null;
    const meta = detectMimeAndKind(filePath);
    if (!meta) return null;
    try {
      const buf = fs.readFileSync(filePath);
      return {
        name: path.basename(filePath),
        path: filePath,
        kind: meta.kind,
        mimeType: meta.mimeType,
        bytes: new Uint8Array(buf),
      };
    } catch {
      return null;
    }
  });

  ipcMain.handle(
    "file:save",
    async (
      _event,
      payload: { filePath: string | null; bytes: Uint8Array; suggestedName?: string }
    ) => {
      try {
        let targetPath = payload.filePath;
        if (!targetPath) {
          const dlg = await dialog.showSaveDialog({
            title: "Save PDF",
            defaultPath: payload.suggestedName || "document.pdf",
            filters: [{ name: "PDF Documents", extensions: ["pdf"] }],
          });
          if (dlg.canceled || !dlg.filePath) return { ok: false, canceled: true };
          targetPath = dlg.filePath;
        }
        fs.writeFileSync(targetPath, Buffer.from(payload.bytes));
        return { ok: true, path: targetPath, name: path.basename(targetPath) };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  );

  ipcMain.handle(
    "file:save-as",
    async (_event, payload: { bytes: Uint8Array; suggestedName?: string }) => {
      try {
        const dlg = await dialog.showSaveDialog({
          title: "Save PDF As",
          defaultPath: payload.suggestedName || "document.pdf",
          filters: [{ name: "PDF Documents", extensions: ["pdf"] }],
        });
        if (dlg.canceled || !dlg.filePath) return { ok: false, canceled: true };
        fs.writeFileSync(dlg.filePath, Buffer.from(payload.bytes));
        return { ok: true, path: dlg.filePath, name: path.basename(dlg.filePath) };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  );

  ipcMain.handle(
    "file:save-multiple",
    async (_event, files: Array<{ name: string; bytes: Uint8Array }>) => {
      try {
        const dlg = await dialog.showOpenDialog({
          title: "Choose Output Folder for Split PDFs",
          properties: ["openDirectory", "createDirectory"],
        });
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
      try {
        const safeName = path.basename(payload.filename || "document.pdf").replace(/[/\\?%*:|"<>]/g, "-");
        const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "eganpdf-mail-"));
        const tempFile = path.join(tempDir, safeName.endsWith(".pdf") ? safeName : `${safeName}.pdf`);
        fs.writeFileSync(tempFile, Buffer.from(payload.bytes));

        if (process.platform === "darwin") {
          await new Promise<void>((resolve, reject) => {
            execFile("open", ["-a", "Mail", tempFile], (err) => {
              if (err) {
                // Fallback to default mail/viewer handler if Apple Mail isn't configured
                shell.showItemInFolder(tempFile);
                reject(err);
              } else {
                resolve();
              }
            });
          });
          return { ok: true };
        }

        // On Windows/Linux, reveal the ready-to-attach file in Explorer/File Manager
        shell.showItemInFolder(tempFile);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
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

  // Encompass IPC handlers
  ipcMain.handle("encompass:get-status", async () => {
    const creds = encompassClient.getCredentials();
    return {
      configured: Boolean(creds?.clientId && creds?.clientSecret && creds?.instanceId),
      instanceId: creds?.instanceId,
      username: creds?.username,
      hasPassword: Boolean(creds?.password),
    };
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

  ipcMain.handle("encompass:test", async () => encompassClient.testConnection());
  ipcMain.handle("encompass:list-folders", async () => encompassClient.listFolders());
  ipcMain.handle("encompass:search-pipeline", async (_event, params) =>
    encompassClient.searchPipeline(params ?? {})
  );
  ipcMain.handle("encompass:list-efolder", async (_event, loanGuid: string) =>
    encompassClient.listEfolder(loanGuid)
  );
  ipcMain.handle(
    "encompass:download-attachment",
    async (_event, args: { loanGuid: string; attachmentId: string }) =>
      encompassClient.downloadAttachment(args.loanGuid, args.attachmentId)
  );
  ipcMain.handle("encompass:upload-attachment", async (_event, payload: EncompassUploadPayload) =>
    encompassClient.uploadAttachment(payload)
  );

  // Auto-updater IPC handlers
  ipcMain.handle("updater:get-status", async () => getUpdateStatus());
  ipcMain.handle("updater:check", async (_event, manual = true) => checkForUpdates(Boolean(manual)));
  ipcMain.handle("updater:download", async () => downloadUpdate());
  ipcMain.handle("updater:install", async () => installUpdate());
  ipcMain.handle("updater:open-releases", async () => openReleasesPage());
}
