import { degrees, PDFDocument, rgb, StandardFonts } from "pdf-lib";
import type { PageAnnotation, PageRef, SourceAsset } from "../types/pdf";

let idCounter = 0;

/** Normalizes smart quotes, dashes, and unsupported Unicode so Helvetica WinAnsi drawText never throws. */
export function sanitizeWinAnsiText(text: string): string {
  return text
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2013\u2014\u2015]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u00A0/g, " ")
    .replace(/[^\x20-\x7E\xA1-\xFF]/g, " ");
}

export function nextId(prefix = "id"): string {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${idCounter}`;
}

export function normalizeRotation(deg: number): 0 | 90 | 180 | 270 {
  const mod = ((Math.round(deg / 90) * 90) % 360 + 360) % 360;
  if (mod === 90 || mod === 180 || mod === 270) return mod;
  return 0;
}

export function getEffectivePageSize(page: PageRef): { widthPt: number; heightPt: number } {
  if (page.rotationDelta === 90 || page.rotationDelta === 270) {
    return { widthPt: page.heightPt, heightPt: page.widthPt };
  }
  return { widthPt: page.widthPt, heightPt: page.heightPt };
}

export async function loadPdfPages(sourceId: string, bytes: Uint8Array): Promise<PageRef[]> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const pages = doc.getPages();
  return pages.map((page, index) => {
    const { width, height } = page.getSize();
    const rot = normalizeRotation(page.getRotation().angle);
    const displayW = rot === 90 || rot === 270 ? height : width;
    const displayH = rot === 90 || rot === 270 ? width : height;
    return {
      id: nextId("pg"),
      sourceId,
      sourcePageIndex: index,
      baseRotation: rot,
      rotationDelta: 0,
      widthPt: displayW,
      heightPt: displayH,
      annotations: [],
    };
  });
}

export function createImagePageRef(
  sourceId: string,
  targetWidthPt = 612,
  targetHeightPt = 792
): PageRef {
  return {
    id: nextId("pg"),
    sourceId,
    sourcePageIndex: 0,
    baseRotation: 0,
    rotationDelta: 0,
    widthPt: targetWidthPt,
    heightPt: targetHeightPt,
    annotations: [],
  };
}

export function replacePageAt(
  pages: PageRef[],
  index: number,
  replacementPages: PageRef[],
  matchTargetSize = true
): PageRef[] {
  if (index < 0 || index >= pages.length) return pages;
  const target = pages[index];
  const targetSize = getEffectivePageSize(target);
  const adapted = replacementPages.map((rp) => {
    if (!matchTargetSize) return rp;
    return {
      ...rp,
      widthPt: targetSize.widthPt,
      heightPt: targetSize.heightPt,
    };
  });
  return [...pages.slice(0, index), ...adapted, ...pages.slice(index + 1)];
}

export function insertPagesAt(
  pages: PageRef[],
  index: number,
  insertedPages: PageRef[]
): PageRef[] {
  const clamped = Math.max(0, Math.min(index, pages.length));
  return [...pages.slice(0, clamped), ...insertedPages, ...pages.slice(clamped)];
}

export function deletePagesByIds(pages: PageRef[], idsToDelete: Set<string>): PageRef[] {
  return pages.filter((p) => !idsToDelete.has(p.id));
}

export function reorderPages(pages: PageRef[], fromIndex: number, toIndex: number): PageRef[] {
  if (
    fromIndex < 0 ||
    fromIndex >= pages.length ||
    toIndex < 0 ||
    toIndex >= pages.length ||
    fromIndex === toIndex
  ) {
    return pages;
  }
  const copy = [...pages];
  const [moved] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, moved);
  return copy;
}

/**
 * Moves one or more selected pages (preserving their relative order) so the moved
 * block starts at the requested 1-based page number (e.g., moving Page 1 to 110
 * places it at Page 110; moving 3 pages to 110 places them cleanly at the end).
 */
export function movePagesToPosition(
  pages: PageRef[],
  idsToMove: Set<string>,
  targetOneBasedPosition: number
): PageRef[] {
  if (idsToMove.size === 0 || pages.length <= 1 || !Number.isFinite(targetOneBasedPosition)) {
    return pages;
  }
  const moving = pages.filter((p) => idsToMove.has(p.id));
  if (moving.length === 0 || moving.length >= pages.length) return pages;

  const remaining = pages.filter((p) => !idsToMove.has(p.id));
  const clampedPos = Math.max(1, Math.min(Math.floor(targetOneBasedPosition), pages.length));
  const insertIdx = Math.min(clampedPos - 1, remaining.length);

  return [
    ...remaining.slice(0, insertIdx),
    ...moving,
    ...remaining.slice(insertIdx),
  ];
}

/**
 * Moves one or more selected pages into an exact inter-page gap index
 * (`0` = before Page 1, `k` = between Page k and Page k+1, `pages.length` = after last page).
 */
export function movePagesToGap(
  pages: PageRef[],
  idsToMove: Set<string>,
  gapIndex: number
): PageRef[] {
  if (idsToMove.size === 0 || pages.length <= 1 || !Number.isFinite(gapIndex)) {
    return pages;
  }
  const clampedGap = Math.max(0, Math.min(Math.floor(gapIndex), pages.length));
  const moving = pages.filter((p) => idsToMove.has(p.id));
  if (moving.length === 0 || moving.length >= pages.length) return pages;

  let insertIdx = 0;
  for (let i = 0; i < clampedGap; i++) {
    if (!idsToMove.has(pages[i].id)) insertIdx += 1;
  }
  const remaining = pages.filter((p) => !idsToMove.has(p.id));
  return [
    ...remaining.slice(0, insertIdx),
    ...moving,
    ...remaining.slice(insertIdx),
  ];
}

/**
 * Human-readable label for an inter-page gap (`0..totalPages`).
 */
export function formatInterPageGapLabel(
  gapIndex: number,
  totalPages: number,
  action = "Drop"
): string {
  if (gapIndex <= 0) return `${action} before Page 1`;
  if (gapIndex >= totalPages) return `${action} after Page ${totalPages}`;
  return `${action} between Page ${gapIndex} & ${gapIndex + 1}`;
}

export function rotatePagesByIds(
  pages: PageRef[],
  idsToRotate: Set<string>,
  deltaDeg: 90 | 180 | 270
): PageRef[] {
  return pages.map((p) => {
    if (!idsToRotate.has(p.id)) return p;
    return {
      ...p,
      rotationDelta: normalizeRotation(p.rotationDelta + deltaDeg),
    };
  });
}

function decodeDataUrl(dataUrl: string): { bytes: Uint8Array; isPng: boolean } | null {
  const match = /^data:image\/(png|jpe?g);base64,(.+)$/i.exec(dataUrl.trim());
  if (!match) return null;
  const isPng = match[1].toLowerCase() === "png";
  const b64 = match[2];
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { bytes, isPng };
}

function parseHexColor(hex?: string): { r: number; g: number; b: number } {
  const clean = (hex || "#0f172a").replace("#", "");
  if (clean.length !== 6) return { r: 0.06, g: 0.09, b: 0.16 };
  const n = parseInt(clean, 16);
  if (Number.isNaN(n)) return { r: 0.06, g: 0.09, b: 0.16 };
  return {
    r: ((n >> 16) & 255) / 255,
    g: ((n >> 8) & 255) / 255,
    b: (n & 255) / 255,
  };
}

async function drawAnnotationsOnUnrotatedPage(
  outDoc: PDFDocument,
  pdfPage: ReturnType<PDFDocument["addPage"]>,
  annotations: PageAnnotation[],
  pageW: number,
  pageH: number
): Promise<void> {
  if (annotations.length === 0) return;

  const font = await outDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await outDoc.embedFont(StandardFonts.HelveticaBold);

  for (const ann of annotations) {
    const x = ann.x * pageW;
    const w = ann.width * pageW;
    const h = ann.height * pageH;
    const y = pageH - (ann.y + ann.height) * pageH;

    if (ann.kind === "whiteout") {
      pdfPage.drawRectangle({
        x,
        y,
        width: w,
        height: h,
        color: rgb(1, 1, 1),
      });
    } else if (ann.kind === "redact") {
      pdfPage.drawRectangle({
        x,
        y,
        width: w,
        height: h,
        color: rgb(0, 0, 0),
      });
    } else if (ann.kind === "highlight") {
      const c = parseHexColor(ann.color ?? "#fde047");
      pdfPage.drawRectangle({
        x,
        y,
        width: w,
        height: h,
        color: rgb(c.r, c.g, c.b),
        opacity: ann.opacity ?? 0.36,
      });
    } else if (ann.kind === "line") {
      const c = parseHexColor(ann.color ?? "#dc2626");
      const startX = ann.x * pageW;
      const startY = pageH - ann.y * pageH;
      const endX = (ann.x2 ?? ann.x + ann.width) * pageW;
      const endY = pageH - (ann.y2 ?? ann.y + ann.height) * pageH;
      pdfPage.drawLine({
        start: { x: startX, y: startY },
        end: { x: endX, y: endY },
        thickness: ann.strokeWidth ?? 2.5,
        color: rgb(c.r, c.g, c.b),
      });
    } else if (ann.kind === "rectangle") {
      const stroke = parseHexColor(ann.color ?? "#dc2626");
      const fill = parseHexColor(ann.fillColor ?? ann.color ?? "#dc2626");
      pdfPage.drawRectangle({
        x,
        y,
        width: w,
        height: h,
        borderColor: rgb(stroke.r, stroke.g, stroke.b),
        borderWidth: ann.strokeWidth ?? 2.5,
        borderOpacity: 1,
        ...(ann.filled
          ? {
              color: rgb(fill.r, fill.g, fill.b),
              opacity: ann.opacity ?? 0.22,
            }
          : {}),
      });
    } else if (ann.kind === "circle") {
      const stroke = parseHexColor(ann.color ?? "#dc2626");
      const fill = parseHexColor(ann.fillColor ?? ann.color ?? "#dc2626");
      pdfPage.drawEllipse({
        x: x + w / 2,
        y: y + h / 2,
        xScale: Math.max(1, w / 2),
        yScale: Math.max(1, h / 2),
        borderColor: rgb(stroke.r, stroke.g, stroke.b),
        borderWidth: ann.strokeWidth ?? 2.5,
        borderOpacity: 1,
        ...(ann.filled
          ? {
              color: rgb(fill.r, fill.g, fill.b),
              opacity: ann.opacity ?? 0.22,
            }
          : {}),
      });
    } else if (ann.kind === "text" || ann.kind === "date") {
      const content = sanitizeWinAnsiText(ann.text ?? "").trim();
      if (!content) continue;
      const size = ann.fontSize ?? 12;
      const c = parseHexColor(ann.color);
      pdfPage.drawText(content, {
        x: x + 2,
        y: y + h - size - 2,
        size,
        font,
        color: rgb(c.r, c.g, c.b),
      });
    } else if (ann.kind === "stamp" || ann.kind === "signature") {
      if (ann.imageDataUrl) {
        const decoded = decodeDataUrl(ann.imageDataUrl);
        if (decoded) {
          const img = decoded.isPng
            ? await outDoc.embedPng(decoded.bytes)
            : await outDoc.embedJpg(decoded.bytes);
          pdfPage.drawImage(img, { x, y, width: w, height: h });
          continue;
        }
      }
      if (ann.text) {
        const safeStampText = sanitizeWinAnsiText(ann.text);
        const c = parseHexColor(ann.color ?? "#b91c1c");
        pdfPage.drawRectangle({
          x,
          y,
          width: w,
          height: h,
          borderColor: rgb(c.r, c.g, c.b),
          borderWidth: 1.5,
        });
        const size = Math.max(9, Math.min(18, h * 0.55));
        pdfPage.drawText(safeStampText, {
          x: x + 6,
          y: y + (h - size) / 2 + 2,
          size,
          font: boldFont,
          color: rgb(c.r, c.g, c.b),
        });
      }
    }
  }
}

export interface BuildPdfOptions {
  flatten?: boolean;
  /**
   * Called when a page contains true redaction boxes (`kind === 'redact'`).
   * Should return a PNG or JPEG byte array of the page rasterized WITH solid black redaction boxes
   * so underlying PDF text/vectors are permanently stripped.
   */
  rasterizeRedactedPage?: (
    page: PageRef
  ) => Promise<{ bytes: Uint8Array; mime: "image/png" | "image/jpeg" }>;
}

export async function buildPdfBytes(
  sources: Map<string, SourceAsset>,
  pages: PageRef[],
  options: BuildPdfOptions = {}
): Promise<Uint8Array> {
  const outDoc = await PDFDocument.create();
  const loadedDocs = new Map<string, PDFDocument>();

  const getLoadedPdf = async (sourceId: string): Promise<PDFDocument> => {
    const existing = loadedDocs.get(sourceId);
    if (existing) return existing;
    const asset = sources.get(sourceId);
    if (!asset || asset.kind !== "pdf") {
      throw new Error(`Missing PDF source asset: ${sourceId}`);
    }
    const doc = await PDFDocument.load(asset.bytes, { ignoreEncryption: true });
    loadedDocs.set(sourceId, doc);
    return doc;
  };

  for (const pageRef of pages) {
    const effective = getEffectivePageSize(pageRef);
    const hasRedaction = pageRef.annotations.some((a) => a.kind === "redact");

    // 1. True burn-in redaction path (destroys underlying PDF text & vectors)
    if (hasRedaction && options.rasterizeRedactedPage) {
      const raster = await options.rasterizeRedactedPage(pageRef);
      const outPage = outDoc.addPage([effective.widthPt, effective.heightPt]);
      const img =
        raster.mime === "image/png"
          ? await outDoc.embedPng(raster.bytes)
          : await outDoc.embedJpg(raster.bytes);
      outPage.drawImage(img, {
        x: 0,
        y: 0,
        width: effective.widthPt,
        height: effective.heightPt,
      });
      continue;
    }

    // 2. Enhanced scan replacement or image source page
    const source = sources.get(pageRef.sourceId);
    if (!source) {
      throw new Error(`Source asset not found: ${pageRef.sourceId}`);
    }

    if (pageRef.enhancedImageBytes || source.kind === "image") {
      const imgBytes = pageRef.enhancedImageBytes ?? source.bytes;
      const mime = pageRef.enhancedMime ?? source.mimeType;
      const outPage = outDoc.addPage([effective.widthPt, effective.heightPt]);

      // White page background
      outPage.drawRectangle({
        x: 0,
        y: 0,
        width: effective.widthPt,
        height: effective.heightPt,
        color: rgb(1, 1, 1),
      });

      const img =
        mime === "image/png" ? await outDoc.embedPng(imgBytes) : await outDoc.embedJpg(imgBytes);
      const scale = Math.min(effective.widthPt / img.width, effective.heightPt / img.height);
      const drawW = img.width * scale;
      const drawH = img.height * scale;
      outPage.drawImage(img, {
        x: (effective.widthPt - drawW) / 2,
        y: (effective.heightPt - drawH) / 2,
        width: drawW,
        height: drawH,
      });

      await drawAnnotationsOnUnrotatedPage(
        outDoc,
        outPage,
        pageRef.annotations,
        effective.widthPt,
        effective.heightPt
      );
      continue;
    }

    // 3. Standard lossless PDF page copy
    const srcDoc = await getLoadedPdf(pageRef.sourceId);
    const totalRot = normalizeRotation(pageRef.baseRotation + pageRef.rotationDelta);

    if (pageRef.annotations.length === 0 || totalRot === 0) {
      const [copied] = await outDoc.copyPages(srcDoc, [pageRef.sourcePageIndex]);
      copied.setRotation(degrees(totalRot));
      outDoc.addPage(copied);
      if (pageRef.annotations.length > 0) {
        const size = copied.getSize();
        await drawAnnotationsOnUnrotatedPage(
          outDoc,
          copied,
          pageRef.annotations,
          size.width,
          size.height
        );
      }
    } else {
      // Page has both non-zero display rotation and annotations:
      // Embed onto an upright page of displayed dimensions so annotation placement is exact.
      const srcPage = srcDoc.getPage(pageRef.sourcePageIndex);
      const embedded = await outDoc.embedPage(srcPage);
      const outPage = outDoc.addPage([effective.widthPt, effective.heightPt]);

      if (totalRot === 90) {
        outPage.drawPage(embedded, {
          x: 0,
          y: effective.heightPt,
          rotate: degrees(-90),
        });
      } else if (totalRot === 180) {
        outPage.drawPage(embedded, {
          x: effective.widthPt,
          y: effective.heightPt,
          rotate: degrees(180),
        });
      } else if (totalRot === 270) {
        outPage.drawPage(embedded, {
          x: effective.widthPt,
          y: 0,
          rotate: degrees(90),
        });
      } else {
        outPage.drawPage(embedded, { x: 0, y: 0 });
      }

      await drawAnnotationsOnUnrotatedPage(
        outDoc,
        outPage,
        pageRef.annotations,
        effective.widthPt,
        effective.heightPt
      );
    }
  }

  if (options.flatten) {
    try {
      outDoc.getForm().flatten();
    } catch {
      // Document has no interactive form fields — ignore safely
    }
  }

  return await outDoc.save();
}

export async function splitPdfByCutIndices(
  sources: Map<string, SourceAsset>,
  pages: PageRef[],
  cutAfterIndices: number[],
  baseName = "document"
): Promise<Array<{ name: string; bytes: Uint8Array }>> {
  if (pages.length === 0) return [];
  const validCuts = Array.from(
    new Set(cutAfterIndices.filter((i) => i >= 0 && i < pages.length - 1))
  ).sort((a, b) => a - b);

  const ranges: Array<[number, number]> = [];
  let start = 0;
  for (const cutIdx of validCuts) {
    ranges.push([start, cutIdx + 1]);
    start = cutIdx + 1;
  }
  ranges.push([start, pages.length]);

  const stem = baseName.replace(/\.pdf$/i, "") || "document";
  const results: Array<{ name: string; bytes: Uint8Array }> = [];

  for (let i = 0; i < ranges.length; i++) {
    const [from, to] = ranges[i];
    const slice = pages.slice(from, to);
    const bytes = await buildPdfBytes(sources, slice);
    results.push({
      name: `${stem}-part-${i + 1}-p${from + 1}-p${to}.pdf`,
      bytes,
    });
  }

  return results;
}
