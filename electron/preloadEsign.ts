import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("eganPdfEsignBridge", {
  consumePendingPdf: () => ipcRenderer.invoke("esign:consume-pending-pdf"),
  onPdfReady: (
    cb: (payload: { filename: string; bytes: Uint8Array }) => void
  ): (() => void) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      payload: { filename: string; bytes: Uint8Array }
    ) => cb(payload);
    ipcRenderer.on("esign:pdf-ready", handler);
    return () => ipcRenderer.removeListener("esign:pdf-ready", handler);
  },
});
