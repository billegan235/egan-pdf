/** Choose a crisp print rasterization scale that stays memory-safe on large closing packets. */
export function getPrintDpiScale(pageCount: number): number {
  if (!Number.isFinite(pageCount) || pageCount <= 25) return 2.6;
  if (pageCount <= 60) return 2.2;
  return 1.8;
}

/** Choose PNG for short documents (razor-sharp text) and high-quality JPEG for larger packets. */
export function getPrintImageFormat(pageCount: number): {
  mime: "image/png" | "image/jpeg";
  quality?: number;
} {
  if (!Number.isFinite(pageCount) || pageCount <= 15) {
    return { mime: "image/png" };
  }
  return { mime: "image/jpeg", quality: 0.94 };
}

/** True when a PDF page is wider than tall by more than a 1pt rounding margin. */
export function isLandscapePage(widthPt: number, heightPt: number): boolean {
  return widthPt > heightPt + 1;
}

/** Normalize the temporary browser/Electron document title shown in OS print dialogs. */
export function formatPrintJobTitle(documentName: string): string {
  const trimmed = documentName.trim();
  return trimmed || "Egan PDF Document";
}
