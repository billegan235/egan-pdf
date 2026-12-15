import type { PageAnnotation } from "../types/pdf";
import { nextId } from "./pdfEngine";

export interface ClipboardSnapshotPayload {
  text?: string;
  imageDataUrl?: string;
  imageWidth?: number;
  imageHeight?: number;
}

export interface CopiedAnnotationEntry {
  annotation: PageAnnotation;
  sourcePageId: string;
  osFingerprintAtCopy: string;
}

const PASTE_OFFSET = 0.025;

function clamp01(val: number): number {
  return Math.max(0, Math.min(1, val));
}

function shiftSegment(a: number, b: number, delta: number): [number, number] {
  const minVal = Math.min(a, b);
  const maxVal = Math.max(a, b);
  let applied = delta;
  if (maxVal + applied > 0.98) {
    applied = -delta;
  }
  if (minVal + applied < 0.02) {
    applied = 0;
  }
  return [clamp01(a + applied), clamp01(b + applied)];
}

/**
 * Produces a lightweight fingerprint for the current system clipboard so Egan PDF
 * knows when an external copy (e.g. from Chrome, Outlook, or Preview) supersedes
 * an internally copied annotation.
 */
export function getClipboardFingerprint(payload: ClipboardSnapshotPayload): string {
  const text = payload.text ?? "";
  const img = payload.imageDataUrl ?? "";
  const imgHead = img.slice(0, 64);
  const imgTail = img.length > 64 ? img.slice(-32) : "";
  return `t:${text}|i:${img.length}:${imgHead}:${imgTail}`;
}

/**
 * Returns true only while the internally copied annotation has not been
 * superseded by newer external content in the OS clipboard.
 */
export function shouldPasteInternalAnnotation(
  copied: CopiedAnnotationEntry | null,
  currentOsPayload: ClipboardSnapshotPayload
): boolean {
  if (!copied) return false;
  return getClipboardFingerprint(currentOsPayload) === copied.osFingerprintAtCopy;
}

/**
 * Clones a copied annotation with a fresh ID. Offsets slightly when pasting
 * back onto the same page so the duplicate is clearly visible.
 */
export function cloneAnnotationForPaste(
  source: PageAnnotation,
  samePage: boolean,
  idFactory: (prefix?: string) => string = nextId
): PageAnnotation {
  const delta = samePage ? PASTE_OFFSET : 0;
  if (source.kind === "line") {
    const [x, x2] = shiftSegment(source.x, source.x2 ?? source.x, delta);
    const [y, y2] = shiftSegment(source.y, source.y2 ?? source.y, delta);
    return {
      ...source,
      id: idFactory("ann"),
      x,
      y,
      x2,
      y2,
    };
  }

  let nextX = source.x + delta;
  let nextY = source.y + delta;
  if (nextX + source.width > 0.99) {
    nextX = Math.max(0.01, source.x - delta);
  }
  if (nextY + source.height > 0.99) {
    nextY = Math.max(0.01, source.y - delta);
  }
  nextX = Math.max(0, Math.min(Math.max(0, 1 - source.width), nextX));
  nextY = Math.max(0, Math.min(Math.max(0, 1 - source.height), nextY));

  return {
    ...source,
    id: idFactory("ann"),
    x: nextX,
    y: nextY,
  };
}

/**
 * Converts plain clipboard text into a movable, editable text annotation
 * centered near the upper portion of the target PDF page.
 */
export function buildPastedTextAnnotation(
  rawText: string,
  idFactory: (prefix?: string) => string = nextId
): PageAnnotation | null {
  const normalized = rawText.replace(/\r\n/g, "\n").trim();
  if (!normalized) return null;

  const lines = normalized.split("\n");
  const longestLine = lines.reduce((max, line) => Math.max(max, line.length), 0);
  const width = Math.max(0.18, Math.min(0.72, longestLine * 0.011 + 0.05));
  const height = Math.max(0.045, Math.min(0.55, lines.length * 0.032 + 0.02));
  const x = Math.max(0.06, Math.min(0.94 - width, (1 - width) / 2));

  return {
    id: idFactory("ann"),
    kind: "text",
    x,
    y: 0.14,
    width,
    height,
    text: normalized,
    fontSize: 13,
    color: "#111827",
  };
}

/**
 * Converts an image data URL from the system clipboard into a movable/resizable
 * image annotation preserving the natural aspect ratio against the target page.
 */
export function buildPastedImageAnnotation(
  imageDataUrl: string,
  imageWidthPx?: number,
  imageHeightPx?: number,
  pageWidthPt = 612,
  pageHeightPt = 792,
  idFactory: (prefix?: string) => string = nextId
): PageAnnotation | null {
  if (!imageDataUrl || !imageDataUrl.startsWith("data:image/")) return null;

  const safePageW = pageWidthPt > 0 ? pageWidthPt : 612;
  const safePageH = pageHeightPt > 0 ? pageHeightPt : 792;
  const natW = imageWidthPx && imageWidthPx > 0 ? imageWidthPx : 320;
  const natH = imageHeightPx && imageHeightPx > 0 ? imageHeightPx : 180;
  const aspect = natW / natH;

  let boxWidthPt = Math.min(safePageW * 0.34, Math.max(safePageW * 0.14, natW * 0.5));
  let boxHeightPt = boxWidthPt / aspect;
  const maxBoxHeightPt = safePageH * 0.34;
  if (boxHeightPt > maxBoxHeightPt) {
    boxHeightPt = maxBoxHeightPt;
    boxWidthPt = boxHeightPt * aspect;
  }

  const width = Math.max(0.06, Math.min(0.8, boxWidthPt / safePageW));
  const height = Math.max(0.04, Math.min(0.8, boxHeightPt / safePageH));

  return {
    id: idFactory("ann"),
    kind: "signature",
    x: Math.max(0.04, (1 - width) / 2),
    y: Math.max(0.06, (1 - height) * 0.3),
    width,
    height,
    imageDataUrl,
  };
}

export type ExternalClipboardAction =
  | { kind: "text"; annotation: PageAnnotation }
  | { kind: "image"; annotation: PageAnnotation };

/**
 * Chooses whether external clipboard content should paste as text or image.
 * Prefers non-empty text (so copied text from Word/Excel/browsers isn't turned
 * into a low-res bitmap when an app writes both text and picture formats).
 */
export function resolveExternalClipboardAction(
  payload: ClipboardSnapshotPayload,
  pageWidthPt = 612,
  pageHeightPt = 792,
  idFactory: (prefix?: string) => string = nextId
): ExternalClipboardAction | null {
  if (payload.text && payload.text.trim().length > 0) {
    const ann = buildPastedTextAnnotation(payload.text, idFactory);
    if (ann) return { kind: "text", annotation: ann };
  }
  if (payload.imageDataUrl) {
    const ann = buildPastedImageAnnotation(
      payload.imageDataUrl,
      payload.imageWidth,
      payload.imageHeight,
      pageWidthPt,
      pageHeightPt,
      idFactory
    );
    if (ann) return { kind: "image", annotation: ann };
  }
  return null;
}
