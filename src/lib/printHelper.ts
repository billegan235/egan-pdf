/** Choose fast JPEG scale for Chromium fallback printing (Windows). */
export function getPrintDpiScale(pageCount: number): number {
  if (!Number.isFinite(pageCount) || pageCount <= 25) return 2.0;
  return 1.6;
}

/** Use fast high-quality JPEG so fallback print preparation never stalls the UI thread. */
export function getPrintImageFormat(_pageCount: number): {
  mime: "image/png" | "image/jpeg";
  quality?: number;
} {
  return { mime: "image/jpeg", quality: 0.92 };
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

export type PrintPageSelectionMode = "all" | "current" | "selected" | "custom";

/** Parse user page range strings like "1-3, 5, 8-10" into sorted unique 1-based page numbers. */
export function parsePageRange(
  input: string,
  totalPages: number
): { ok: true; pages: number[] } | { ok: false; error: string } {
  if (!Number.isInteger(totalPages) || totalPages < 1) {
    return { ok: false, error: "Document has no pages to print." };
  }
  const trimmed = input.trim();
  if (!trimmed) {
    return { ok: false, error: "Enter pages like 1-3, 5, 8-10." };
  }

  const picked = new Set<number>();
  const tokens = trimmed
    .split(/[,;]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  if (tokens.length === 0) {
    return { ok: false, error: "Enter pages like 1-3, 5, 8-10." };
  }

  for (const token of tokens) {
    const singleMatch = /^(\d+)$/.exec(token);
    if (singleMatch) {
      const n = parseInt(singleMatch[1], 10);
      if (n < 1 || n > totalPages) {
        return { ok: false, error: `Page ${n} is out of range (1–${totalPages}).` };
      }
      picked.add(n);
      continue;
    }

    const rangeMatch = /^(\d+)\s*-\s*(\d+)$/.exec(token);
    if (rangeMatch) {
      let start = parseInt(rangeMatch[1], 10);
      let end = parseInt(rangeMatch[2], 10);
      if (start < 1 || start > totalPages || end < 1 || end > totalPages) {
        return {
          ok: false,
          error: `Range "${token}" is out of range (1–${totalPages}).`,
        };
      }
      if (start > end) {
        [start, end] = [end, start];
      }
      for (let p = start; p <= end; p++) {
        picked.add(p);
      }
      continue;
    }

    return {
      ok: false,
      error: `Invalid page syntax "${token}". Use numbers or ranges like 1-3, 5.`,
    };
  }

  return { ok: true, pages: Array.from(picked).sort((a, b) => a - b) };
}

/** Resolve whichever print scope the user selected into sorted 1-based page numbers. */
export function resolvePagesToPrint(
  mode: PrintPageSelectionMode,
  totalPages: number,
  currentPage: number,
  selectedOneBasedPages: number[],
  customRangeInput: string
): { ok: true; pages: number[] } | { ok: false; error: string } {
  if (!Number.isInteger(totalPages) || totalPages < 1) {
    return { ok: false, error: "Document has no pages to print." };
  }

  if (mode === "all") {
    return {
      ok: true,
      pages: Array.from({ length: totalPages }, (_, i) => i + 1),
    };
  }

  if (mode === "current") {
    const clamped = Math.max(1, Math.min(Math.round(currentPage || 1), totalPages));
    return { ok: true, pages: [clamped] };
  }

  if (mode === "selected") {
    const valid = Array.from(
      new Set(selectedOneBasedPages.filter((n) => Number.isInteger(n) && n >= 1 && n <= totalPages))
    ).sort((a, b) => a - b);
    if (valid.length === 0) {
      return { ok: false, error: "No pages are currently selected." };
    }
    return { ok: true, pages: valid };
  }

  return parsePageRange(customRangeInput, totalPages);
}
