/// <reference types="vite/client" />

import type { ClearPdfBridge } from "../electron/types";

declare global {
  interface Window {
    clearPdf?: ClearPdfBridge;
  }
}
