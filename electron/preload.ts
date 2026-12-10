import { contextBridge, ipcRenderer, webUtils } from "electron";
import type {
  ClearPdfBridge,
  EncompassCredentials,
  EncompassUploadPayload,
  OpenFileResult,
  RecentFileEntry,
  SavedStamp,
  UpdateStatus,
} from "./types";

const bridge: ClearPdfBridge = {
  signalRendererReady: () => {
    ipcRenderer.send("app:renderer-ready");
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
};

contextBridge.exposeInMainWorld("clearPdf", bridge);
