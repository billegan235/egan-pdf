import { contextBridge, ipcRenderer, webUtils } from "electron";
import type {
  AiCommandMessage,
  AiDocumentContext,
  AiLiveEvent,
  AiSettings,
  ClearPdfBridge,
  EncompassCredentials,
  EncompassUploadPayload,
  OpenFileResult,
  OutlookDraftPayload,
  PrintPdfDirectPayload,
  PrintWindowOptions,
  RecentFileEntry,
  SavedStamp,
  UpdateStatus,
} from "./types";

const bridge: ClearPdfBridge = {
  signalRendererReady: () => {
    ipcRenderer.send("app:renderer-ready");
  },

  readClipboardText: () => ipcRenderer.invoke("clipboard:read-text"),
  readClipboardPayload: () => ipcRenderer.invoke("clipboard:read-payload"),
  writeClipboardText: (text: string) => ipcRenderer.invoke("clipboard:write-text", text),
  pasteNative: () => ipcRenderer.invoke("clipboard:paste-native"),
  setClipboardContextState: (state: { canCopy: boolean; canCut: boolean }) => {
    ipcRenderer.send("clipboard:set-context-state", state);
  },

  openNewWindow: (initialFile?: OpenFileResult) => ipcRenderer.invoke("window:open-new", initialFile),

  closeCurrentWindow: () => {
    ipcRenderer.send("window:close-current");
  },

  getPathForFile: (file: File) => {
    try {
      return webUtils.getPathForFile(file) || "";
    } catch {
      return "";
    }
  },

  onExternalFileOpen: (cb: (file: OpenFileResult) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, file: OpenFileResult) => cb(file);
    ipcRenderer.on("file:opened-external", handler);
    return () => ipcRenderer.removeListener("file:opened-external", handler);
  },

  onMenuCommand: (cb: (cmd: string) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, cmd: string) => cb(cmd);
    ipcRenderer.on("menu:command", handler);
    return () => ipcRenderer.removeListener("menu:command", handler);
  },

  openPdfDialog: (multi = false) => ipcRenderer.invoke("file:open-dialog", multi),

  openPageSourceDialog: (multi = false) => ipcRenderer.invoke("file:open-page-source-dialog", multi),

  convertFileBytes: (name: string, bytes: Uint8Array) =>
    ipcRenderer.invoke("file:convert-bytes", { name, bytes }),

  readFilePath: (filePath: string) => ipcRenderer.invoke("file:read-path", filePath),

  savePdf: (filePath: string | null, bytes: Uint8Array, suggestedName?: string) =>
    ipcRenderer.invoke("file:save", { filePath, bytes, suggestedName }),

  savePdfAs: (bytes: Uint8Array, suggestedName?: string) =>
    ipcRenderer.invoke("file:save-as", { bytes, suggestedName }),

  saveMultiplePdfs: (files: Array<{ name: string; bytes: Uint8Array }>) =>
    ipcRenderer.invoke("file:save-multiple", files),

  emailPdf: (filename: string, bytes: Uint8Array) =>
    ipcRenderer.invoke("file:email-pdf", { filename, bytes }),

  openExternalUrl: (url: string) => ipcRenderer.invoke("shell:open-external", url),

  getPrinters: () => ipcRenderer.invoke("print:get-printers"),

  printPdfDirect: (payload: PrintPdfDirectPayload) =>
    ipcRenderer.invoke("print:pdf-direct", payload),

  printWindow: (options?: PrintWindowOptions) => ipcRenderer.invoke("window:print", options),

  loadStamps: () => ipcRenderer.invoke("stamps:load"),

  saveStamps: (stamps: SavedStamp[]) => ipcRenderer.invoke("stamps:save", stamps),

  recents: {
    list: () => ipcRenderer.invoke("recents:list"),
    add: (filePath: string, name?: string) =>
      ipcRenderer.invoke("recents:add", { filePath, name }),
    open: (filePath: string) => ipcRenderer.invoke("recents:open", filePath),
    clear: () => ipcRenderer.invoke("recents:clear"),
    onUpdated: (cb: (entries: RecentFileEntry[]) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, entries: RecentFileEntry[]) =>
        cb(entries);
      ipcRenderer.on("recents:updated", handler);
      return () => ipcRenderer.removeListener("recents:updated", handler);
    },
  },

  encompass: {
    getStatus: () => ipcRenderer.invoke("encompass:get-status"),
    saveCredentials: (creds: EncompassCredentials) =>
      ipcRenderer.invoke("encompass:save-credentials", creds),
    clearCredentials: () => ipcRenderer.invoke("encompass:clear-credentials"),
    testConnection: () => ipcRenderer.invoke("encompass:test"),
    listFolders: () => ipcRenderer.invoke("encompass:list-folders"),
    searchPipeline: (params) => ipcRenderer.invoke("encompass:search-pipeline", params),
    listEfolder: (loanGuid: string) => ipcRenderer.invoke("encompass:list-efolder", loanGuid),
    downloadAttachment: (loanGuid: string, attachmentId: string) =>
      ipcRenderer.invoke("encompass:download-attachment", { loanGuid, attachmentId }),
    uploadAttachment: (payload: EncompassUploadPayload) =>
      ipcRenderer.invoke("encompass:upload-attachment", payload),
  },

  updater: {
    getStatus: () => ipcRenderer.invoke("updater:get-status"),
    checkForUpdates: (manual = true) => ipcRenderer.invoke("updater:check", manual),
    downloadUpdate: () => ipcRenderer.invoke("updater:download"),
    installUpdate: () => ipcRenderer.invoke("updater:install"),
    openReleasesPage: () => ipcRenderer.invoke("updater:open-releases"),
    onStatus: (cb: (status: UpdateStatus) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, status: UpdateStatus) => cb(status);
      ipcRenderer.on("updater:status", handler);
      return () => ipcRenderer.removeListener("updater:status", handler);
    },
  },

  ai: {
    getStatus: () => ipcRenderer.invoke("ai:get-status"),
    saveSettings: (payload: { apiKey?: string; settings: AiSettings }) =>
      ipcRenderer.invoke("ai:save-settings", payload),
    clearApiKey: () => ipcRenderer.invoke("ai:clear-api-key"),
    pickSearchFolder: () => ipcRenderer.invoke("ai:pick-search-folder"),
    testConnection: (candidateApiKey?: string) =>
      ipcRenderer.invoke("ai:test-connection", candidateApiKey),
    runSignatureAudit: (payload: {
      bytes: Uint8Array;
      documentName: string;
      totalPages: number;
      thorough?: boolean;
    }) => ipcRenderer.invoke("ai:run-signature-audit", payload),
    runCommand: (payload: {
      prompt: string;
      history: AiCommandMessage[];
      docContext: AiDocumentContext;
      pdfBytes?: Uint8Array;
    }) => ipcRenderer.invoke("ai:run-command", payload),
    analyzeDocument: (payload: {
      bytes: Uint8Array;
      documentName: string;
      totalPages: number;
      currentPage: number;
      question: string;
      pageNumbers?: number[];
    }) => ipcRenderer.invoke("ai:analyze-document", payload),
    classifyEfolder: (payload: {
      documentName: string;
      textPreview?: string;
      pdfBytes?: Uint8Array;
      documents: unknown[];
    }) => ipcRenderer.invoke("ai:classify-efolder", payload),
    searchLocalFiles: (query: string) => ipcRenderer.invoke("ai:search-local-files", query),
    checkMicPermission: () => ipcRenderer.invoke("ai:check-mic-permission"),
    liveStart: (docContext: AiDocumentContext) => ipcRenderer.invoke("ai:live-start", docContext),
    liveSendAudio: (base64Pcm16k: string) => ipcRenderer.send("ai:live-audio", base64Pcm16k),
    liveSendText: (text: string) => ipcRenderer.send("ai:live-text", text),
    liveSendToolResults: (
      results: Array<{ id: string; name: string; response: Record<string, unknown> }>
    ) => ipcRenderer.send("ai:live-tool-results", results),
    liveStop: () => ipcRenderer.invoke("ai:live-stop"),
    onLiveEvent: (cb: (event: AiLiveEvent) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, eventPayload: AiLiveEvent) =>
        cb(eventPayload);
      ipcRenderer.on("ai:live-event", handler);
      return () => ipcRenderer.removeListener("ai:live-event", handler);
    },
  },

  outlook: {
    getStatus: () => ipcRenderer.invoke("outlook:get-status"),
    signIn: (overrides?: { tenantId?: string; clientId?: string }) =>
      ipcRenderer.invoke("outlook:sign-in", overrides),
    signOut: () => ipcRenderer.invoke("outlook:sign-out"),
    searchAttachments: (query: string) => ipcRenderer.invoke("outlook:search-attachments", query),
    downloadAttachment: (messageId: string, attachmentId: string, filename: string) =>
      ipcRenderer.invoke("outlook:download-attachment", { messageId, attachmentId, filename }),
    createDraft: (payload: OutlookDraftPayload) =>
      ipcRenderer.invoke("outlook:create-draft", payload),
    draftEmailWithAi: (payload: {
      instructions: string;
      documentName?: string;
      currentSummary?: string;
    }) => ipcRenderer.invoke("outlook:draft-with-ai", payload),
  },

  esign: {
    openStudio: (payload?: { filename: string; bytes: Uint8Array } | null) =>
      ipcRenderer.invoke("esign:open-studio", payload ?? null),
  },
};

contextBridge.exposeInMainWorld("clearPdf", bridge);
