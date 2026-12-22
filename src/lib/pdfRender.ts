import * as pdfjsLib from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { PDFDocument } from "pdf-lib";
import type { PageAnnotation, PageRef, SourceAsset } from "../types/pdf";
import { enhanceScanImageData, isBlankImageData, type ScanEnhanceOptions } from "./imageOps";
import { buildPdfBytes, getEffectivePageSize, nextId, normalizeRotation } from "./pdfEngine";
import {
  classifyLinkDestination,
  computeTextItemSlicePdfRect,
  extractPlainTextUrls,
  rectsOverlapSignificantly,
  resolvePdfRectToNormalizedBox,
  type PdfPageLink,
} from "./pdfLinks";
import { getPrintDpiScale, getPrintImageFormat, isLandscapePage } from "./printHelper";

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

function getPdfAssetUrl(subpath: string): string | undefined {
  if (typeof window === "undefined" || window.location.protocol === "about:") {
    return undefined;
  }
  return new URL(`./pdfjs/${subpath}/`, window.location.href).href;
}

const pdfDocCache = new Map<string, Promise<pdfjsLib.PDFDocumentProxy>>();

export function clearPdfRenderCache(sourceId?: string): void {
  if (sourceId) {
    const existing = pdfDocCache.get(sourceId);
    if (existing) {
      existing.then((doc) => doc.destroy()).catch(() => {});
      pdfDocCache.delete(sourceId);
    }
    return;
  }
  for (const [, p] of pdfDocCache) {
    p.then((doc) => doc.destroy()).catch(() => {});
  }
  pdfDocCache.clear();
}

async function getPdfProxy(source: SourceAsset): Promise<pdfjsLib.PDFDocumentProxy> {
  const existing = pdfDocCache.get(source.id);
  if (existing) return existing;

  // Always pass a copy so pdf.js worker transfer never detaches our immutable source bytes
  const cMapUrl = getPdfAssetUrl("cmaps");
  const standardFontDataUrl = getPdfAssetUrl("standard_fonts");
  const loadingTask = pdfjsLib.getDocument({
    data: source.bytes.slice(),
    useWorkerFetch: false,
    isEvalSupported: false,
    ...(cMapUrl ? { cMapUrl, cMapPacked: true } : {}),
    ...(standardFontDataUrl ? { standardFontDataUrl } : {}),
  });
  const promise = loadingTask.promise;
  pdfDocCache.set(source.id, promise);
  return promise;
}

export async function loadPdfPagesFallback(sourceId: string, bytes: Uint8Array): Promise<PageRef[]> {
  const cMapUrl = getPdfAssetUrl("cmaps");
  const standardFontDataUrl = getPdfAssetUrl("standard_fonts");
  const loadingTask = pdfjsLib.getDocument({
    data: bytes.slice(),
    useWorkerFetch: false,
    isEvalSupported: false,
    ...(cMapUrl ? { cMapUrl, cMapPacked: true } : {}),
    ...(standardFontDataUrl ? { standardFontDataUrl } : {}),
  });
  const proxy = await loadingTask.promise;
  const pages: PageRef[] = [];
  for (let i = 1; i <= proxy.numPages; i++) {
    const p = await proxy.getPage(i);
    const vp = p.getViewport({ scale: 1 });
    pages.push({
      id: nextId("pg"),
      sourceId,
      sourcePageIndex: i - 1,
      baseRotation: normalizeRotation(p.rotate || 0),
      rotationDelta: 0,
      widthPt: vp.width,
      heightPt: vp.height,
      annotations: [],
    });
  }
  await proxy.destroy();
  return pages;
}

function loadImageElement(bytes: Uint8Array, mimeType: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const blob = new Blob([new Uint8Array(bytes)], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

function loadImageDataUrl(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = dataUrl;
  });
}

export interface RenderOptions {
  isCancelled?: () => boolean;
  onCancelReady?: (cancel: () => void) => void;
}

/**
 * Renders a PageRef's base content onto an offscreen canvas first and blits atomically
 * onto the target canvas, preventing blank flashes and pdf.js same-canvas collisions.
 */
export async function renderBasePageToCanvas(
  sources: Map<string, SourceAsset>,
  pageRef: PageRef,
  canvas: HTMLCanvasElement,
  targetPixelWidth: number,
  options?: RenderOptions
): Promise<void> {
  const source = sources.get(pageRef.sourceId);
  if (!source) {
    throw new Error(`Missing source asset: ${pageRef.sourceId}`);
  }

  const effective = getEffectivePageSize(pageRef);
  const aspect = effective.heightPt / effective.widthPt;
  const pxW = Math.max(1, Math.round(targetPixelWidth));
  const pxH = Math.max(1, Math.round(pxW * aspect));

  const scratch = document.createElement("canvas");
  scratch.width = pxW;
  scratch.height = pxH;
  const scratchCtx = scratch.getContext("2d");
  if (!scratchCtx) return;

  scratchCtx.fillStyle = "#ffffff";
  scratchCtx.fillRect(0, 0, pxW, pxH);

  if (pageRef.enhancedImageBytes || source.kind === "image") {
    const bytes = pageRef.enhancedImageBytes ?? source.bytes;
    const mime = pageRef.enhancedMime ?? source.mimeType;
    const img = await loadImageElement(bytes, mime);
    if (options?.isCancelled?.()) return;

    scratchCtx.save();
    if (pageRef.enhancedImageBytes) {
      const scale = Math.min(pxW / img.width, pxH / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      scratchCtx.drawImage(img, (pxW - dw) / 2, (pxH - dh) / 2, dw, dh);
    } else {
      scratchCtx.translate(pxW / 2, pxH / 2);
      scratchCtx.rotate((pageRef.rotationDelta * Math.PI) / 180);
      const boxW = pageRef.rotationDelta === 90 || pageRef.rotationDelta === 270 ? pxH : pxW;
      const boxH = pageRef.rotationDelta === 90 || pageRef.rotationDelta === 270 ? pxW : pxH;
      const scale = Math.min(boxW / img.width, boxH / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      scratchCtx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
    }
    scratchCtx.restore();
  } else {
    const proxy = await getPdfProxy(source);
    if (options?.isCancelled?.()) return;
    const pdfPage = await proxy.getPage(pageRef.sourcePageIndex + 1);
    if (options?.isCancelled?.()) return;
    const totalRot = normalizeRotation(pageRef.baseRotation + pageRef.rotationDelta);
    const baseViewport = pdfPage.getViewport({ scale: 1, rotation: totalRot });
    const renderScale = pxW / baseViewport.width;
    const viewport = pdfPage.getViewport({ scale: renderScale, rotation: totalRot });

    scratch.width = Math.max(1, Math.round(viewport.width));
    scratch.height = Math.max(1, Math.round(viewport.height));
    scratchCtx.fillStyle = "#ffffff";
    scratchCtx.fillRect(0, 0, scratch.width, scratch.height);

    const renderTask = pdfPage.render({ canvasContext: scratchCtx, viewport });
    options?.onCancelReady?.(() => {
      try {
        renderTask.cancel();
      } catch {
        // ignore
      }
    });
    await renderTask.promise;
    if (options?.isCancelled?.()) return;
  }

  canvas.width = scratch.width;
  canvas.height = scratch.height;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.drawImage(scratch, 0, 0);
  }
}

/**
 * Renders the selectable PDF text layer into an empty container matching
 * the pixel dimensions of the rendered page canvas.
 */
export async function renderTextLayerToDiv(
  source: SourceAsset | undefined,
  pageRef: PageRef,
  container: HTMLElement,
  pxW: number,
  pxH: number,
  options?: { isCancelled?: () => boolean }
): Promise<void> {
  if (!source || source.kind !== "pdf" || pageRef.enhancedImageBytes) {
    container.replaceChildren();
    return;
  }

  const proxy = await getPdfProxy(source);
  if (options?.isCancelled?.()) return;

  const pdfPage = await proxy.getPage(pageRef.sourcePageIndex + 1);
  if (options?.isCancelled?.()) return;

  const totalRot = normalizeRotation(pageRef.baseRotation + pageRef.rotationDelta);
  const baseViewport = pdfPage.getViewport({ scale: 1, rotation: totalRot });
  const renderScale = baseViewport.width > 0 ? pxW / baseViewport.width : 1;
  const viewport = pdfPage.getViewport({ scale: renderScale, rotation: totalRot });

  const textContent = await pdfPage.getTextContent();
  if (options?.isCancelled?.()) return;

  container.replaceChildren();
  container.style.width = `${Math.max(1, Math.round(pxW))}px`;
  container.style.height = `${Math.max(1, Math.round(pxH))}px`;
  container.style.setProperty("--scale-factor", String(viewport.scale));

  const textLayer = new pdfjsLib.TextLayer({
    textContentSource: textContent,
    container,
    viewport,
  });

  if (options?.isCancelled?.()) {
    textLayer.cancel();
    return;
  }

  await textLayer.render();
  if (options?.isCancelled?.()) {
    textLayer.cancel();
    container.replaceChildren();
  }
}

interface RawLinkAnnotation {
  id?: string;
  subtype?: string;
  rect?: number[];
  url?: string;
  unsafeUrl?: string;
  dest?: string | unknown[] | null;
  action?: string;
}

/**
 * Extracts clickable PDF link annotations (external web URLs and internal page jumps)
 * plus plain-text URLs rendered inside the page text layer.
 */
export async function extractPageLinks(
  source: SourceAsset | undefined,
  pageRef: PageRef,
  options?: { isCancelled?: () => boolean }
): Promise<PdfPageLink[]> {
  if (!source || source.kind !== "pdf" || pageRef.enhancedImageBytes) {
    return [];
  }

  const proxy = await getPdfProxy(source);
  if (options?.isCancelled?.()) return [];

  const pdfPage = await proxy.getPage(pageRef.sourcePageIndex + 1);
  if (options?.isCancelled?.()) return [];

  const totalRot = normalizeRotation(pageRef.baseRotation + pageRef.rotationDelta);
  const viewport = pdfPage.getViewport({ scale: 1, rotation: totalRot });
  const results: PdfPageLink[] = [];

  try {
    const rawAnns = (await pdfPage.getAnnotations({ intent: "display" })) as RawLinkAnnotation[];
    if (options?.isCancelled?.()) return [];

    for (let i = 0; i < rawAnns.length; i++) {
      const ann = rawAnns[i];
      if (ann?.subtype !== "Link" || !Array.isArray(ann.rect)) continue;
      const box = resolvePdfRectToNormalizedBox(ann.rect, viewport);
      if (!box) continue;

      const rawUrl =
        typeof ann.url === "string" && ann.url.trim()
          ? ann.url
          : typeof ann.unsafeUrl === "string" && ann.unsafeUrl.trim()
            ? ann.unsafeUrl
            : "";

      if (rawUrl) {
        const cls = classifyLinkDestination(rawUrl);
        results.push({
          id: ann.id || `lnk-ann-${i}`,
          kind: "external",
          ...box,
          url: cls.allowed ? cls.normalizedUrl : undefined,
          blocked: !cls.allowed,
          suspicious: cls.suspicious,
          warningReason: cls.reason,
          label: cls.allowed
            ? `Open ${cls.normalizedUrl}`
            : `Blocked link: ${cls.reason || "Unsafe link"}`,
        });
        continue;
      }

      if (ann.dest) {
        try {
          const explicitDest =
            typeof ann.dest === "string" ? await proxy.getDestination(ann.dest) : ann.dest;
          if (Array.isArray(explicitDest) && explicitDest.length > 0) {
            const ref = explicitDest[0];
            let targetIdx: number | null = null;
            if (typeof ref === "number" && Number.isFinite(ref)) {
              targetIdx = ref;
            } else if (ref && typeof ref === "object") {
              targetIdx = await proxy.getPageIndex(
                ref as Parameters<pdfjsLib.PDFDocumentProxy["getPageIndex"]>[0]
              );
            }
            if (targetIdx !== null && targetIdx >= 0 && targetIdx < proxy.numPages) {
              results.push({
                id: ann.id || `lnk-dest-${i}`,
                kind: "internal",
                ...box,
                targetSourcePageIndex: targetIdx,
                label: `Jump to page ${targetIdx + 1}`,
              });
            }
          }
        } catch {
          // Ignore malformed PDF destinations
        }
        continue;
      }

      if (
        ann.action === "NextPage" ||
        ann.action === "PrevPage" ||
        ann.action === "FirstPage" ||
        ann.action === "LastPage"
      ) {
        const curIdx = pageRef.sourcePageIndex;
        const targetIdx =
          ann.action === "FirstPage"
            ? 0
            : ann.action === "LastPage"
              ? proxy.numPages - 1
              : ann.action === "NextPage"
                ? Math.min(proxy.numPages - 1, curIdx + 1)
                : Math.max(0, curIdx - 1);
        results.push({
          id: ann.id || `lnk-act-${i}`,
          kind: "internal",
          ...box,
          targetSourcePageIndex: targetIdx,
          label: `Jump to page ${targetIdx + 1}`,
        });
      }
    }
  } catch {
    // Continue gracefully if annotations cannot be parsed
  }

  if (options?.isCancelled?.()) return [];

  try {
    const textContent = await pdfPage.getTextContent();
    if (options?.isCancelled?.()) return [];
    let autoCount = 0;
    for (const item of textContent.items) {
      if (!("str" in item) || !item.str || !Array.isArray(item.transform)) continue;
      const matches = extractPlainTextUrls(item.str);
      if (matches.length === 0) continue;
      for (const m of matches) {
        const pdfRect = computeTextItemSlicePdfRect(
          item.transform,
          typeof item.width === "number" ? item.width : 0,
          typeof item.height === "number" ? item.height : 0,
          item.str.length,
          m.start,
          m.end
        );
        if (!pdfRect) continue;
        const box = resolvePdfRectToNormalizedBox(pdfRect, viewport);
        if (!box) continue;
        if (results.some((existing) => rectsOverlapSignificantly(existing, box))) continue;
        const cls = classifyLinkDestination(m.raw);
        results.push({
          id: `lnk-txt-${autoCount++}`,
          kind: "external",
          ...box,
          url: cls.allowed ? cls.normalizedUrl : undefined,
          blocked: !cls.allowed,
          suspicious: cls.suspicious,
          warningReason: cls.reason,
          label: cls.allowed
            ? `Open ${cls.normalizedUrl}`
            : `Blocked link: ${cls.reason || "Unsafe link"}`,
        });
      }
    }
  } catch {
    // Ignore text scan errors
  }

  return results;
}

export async function paintAnnotationsOnCanvas(
  ctx: CanvasRenderingContext2D,
  annotations: PageAnnotation[],
  widthPx: number,
  heightPx: number
): Promise<void> {
  for (const ann of annotations) {
    const x = ann.x * widthPx;
    const y = ann.y * heightPx;
    const w = ann.width * widthPx;
    const h = ann.height * heightPx;

    if (ann.kind === "whiteout") {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(x, y, w, h);
    } else if (ann.kind === "redact") {
      ctx.fillStyle = "#000000";
      ctx.fillRect(x, y, w, h);
    } else if (ann.kind === "highlight") {
      ctx.save();
      ctx.globalCompositeOperation = "multiply";
      ctx.globalAlpha = ann.opacity ?? 0.42;
      ctx.fillStyle = ann.color || "#fde047";
      ctx.fillRect(x, y, w, h);
      ctx.restore();
    } else if (ann.kind === "line") {
      const startX = ann.x * widthPx;
      const startY = ann.y * heightPx;
      const endX = (ann.x2 ?? ann.x + ann.width) * widthPx;
      const endY = (ann.y2 ?? ann.y + ann.height) * heightPx;
      ctx.save();
      ctx.strokeStyle = ann.color || "#dc2626";
      ctx.lineWidth = Math.max(1.5, ((ann.strokeWidth ?? 2.5) / 612) * widthPx);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.lineTo(endX, endY);
      ctx.stroke();
      ctx.restore();
    } else if (ann.kind === "rectangle") {
      const col = ann.color || "#dc2626";
      const lw = Math.max(1.5, ((ann.strokeWidth ?? 2.5) / 612) * widthPx);
      ctx.save();
      if (ann.filled) {
        ctx.globalAlpha = ann.opacity ?? 0.22;
        ctx.fillStyle = ann.fillColor || col;
        ctx.fillRect(x, y, w, h);
      }
      ctx.globalAlpha = 1;
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.strokeRect(x, y, w, h);
      ctx.restore();
    } else if (ann.kind === "circle") {
      const col = ann.color || "#dc2626";
      const lw = Math.max(1.5, ((ann.strokeWidth ?? 2.5) / 612) * widthPx);
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(
        x + w / 2,
        y + h / 2,
        Math.max(1, w / 2),
        Math.max(1, h / 2),
        0,
        0,
        Math.PI * 2
      );
      if (ann.filled) {
        ctx.globalAlpha = ann.opacity ?? 0.22;
        ctx.fillStyle = ann.fillColor || col;
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.stroke();
      ctx.restore();
    } else if (ann.kind === "text" || ann.kind === "date") {
      const sizePx = ((ann.fontSize ?? 12) / 612) * widthPx;
      ctx.fillStyle = ann.color || "#0f172a";
      ctx.font = `${Math.max(10, Math.round(sizePx))}px -apple-system, BlinkMacSystemFont, Helvetica, Arial, sans-serif`;
      ctx.textBaseline = "top";
      ctx.fillText(ann.text ?? "", x + 2, y + 2);
    } else if (ann.kind === "stamp" || ann.kind === "signature") {
      if (ann.imageDataUrl) {
        try {
          const img = await loadImageDataUrl(ann.imageDataUrl);
          ctx.drawImage(img, x, y, w, h);
          continue;
        } catch {
          // fall through to text stamp if image fails
        }
      }
      if (ann.text) {
        const col = ann.color || "#b91c1c";
        ctx.strokeStyle = col;
        ctx.lineWidth = Math.max(2, widthPx * 0.0025);
        ctx.strokeRect(x, y, w, h);
        ctx.fillStyle = col;
        const sizePx = Math.max(11, Math.round(h * 0.55));
        ctx.font = `700 ${sizePx}px -apple-system, BlinkMacSystemFont, Helvetica, Arial, sans-serif`;
        ctx.textBaseline = "middle";
        ctx.fillText(ann.text, x + 8, y + h / 2);
      }
    }
  }
}

export async function rasterizePageForRedactionOrExport(
  sources: Map<string, SourceAsset>,
  pageRef: PageRef,
  dpiScale = 2.0,
  options: { grayscale?: boolean; jpegQuality?: number } = {}
): Promise<{ bytes: Uint8Array; mime: "image/png" | "image/jpeg" }> {
  const effective = getEffectivePageSize(pageRef);
  const targetW = Math.round(effective.widthPt * dpiScale);
  const canvas = document.createElement("canvas");
  await renderBasePageToCanvas(sources, pageRef, canvas, targetW);
  const ctx = canvas.getContext("2d");
  if (ctx) {
    await paintAnnotationsOnCanvas(ctx, pageRef.annotations, canvas.width, canvas.height);

    if (options.grayscale) {
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const enhanced = enhanceScanImageData(imgData.data, canvas.width, canvas.height, {
        whitenBackground: false,
        sharpenContrast: false,
        grayscale: true,
      });
      imgData.data.set(enhanced);
      ctx.putImageData(imgData, 0, 0);
    }
  }

  const quality = options.jpegQuality ?? 0.88;
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Canvas toBlob failed"))),
      "image/jpeg",
      quality
    );
  });
  return { bytes: new Uint8Array(await blob.arrayBuffer()), mime: "image/jpeg" };
}

export async function detectBlankPages(
  sources: Map<string, SourceAsset>,
  pages: PageRef[],
  onProgress?: (done: number, total: number) => void
): Promise<Array<{ pageId: string; pageNumber: number; inkRatio: number }>> {
  const blanks: Array<{ pageId: string; pageNumber: number; inkRatio: number }> = [];
  const canvas = document.createElement("canvas");

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    await renderBasePageToCanvas(sources, page, canvas, 380);
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const res = isBlankImageData(imgData.data, canvas.width, canvas.height);
      if (res.isBlank && page.annotations.length === 0) {
        blanks.push({
          pageId: page.id,
          pageNumber: i + 1,
          inkRatio: res.inkRatio,
        });
      }
    }
    onProgress?.(i + 1, pages.length);
  }

  return blanks;
}

export async function cleanScanPages(
  sources: Map<string, SourceAsset>,
  pages: PageRef[],
  targetPageIds: Set<string>,
  options: ScanEnhanceOptions,
  onProgress?: (done: number, total: number) => void
): Promise<PageRef[]> {
  const targets = pages.filter((p) => targetPageIds.has(p.id));
  const total = targets.length;
  let completed = 0;
  const canvas = document.createElement("canvas");
  const updatedById = new Map<string, PageRef>();

  for (const page of targets) {
    const effective = getEffectivePageSize(page);
    // Crisp ~150-180 DPI target width
    const targetW = Math.min(1800, Math.max(1150, Math.round(effective.widthPt * 2.1)));
    await renderBasePageToCanvas(sources, page, canvas, targetW);
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const enhanced = enhanceScanImageData(imgData.data, canvas.width, canvas.height, options);
      imgData.data.set(enhanced);
      ctx.putImageData(imgData, 0, 0);

      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error("Canvas export failed"))),
          "image/jpeg",
          0.88
        );
      });
      updatedById.set(page.id, {
        ...page,
        baseRotation: 0,
        rotationDelta: 0,
        widthPt: effective.widthPt,
        heightPt: effective.heightPt,
        enhancedImageBytes: new Uint8Array(await blob.arrayBuffer()),
        enhancedMime: "image/jpeg",
      });
    }
    completed += 1;
    onProgress?.(completed, total);
  }

  return pages.map((p) => updatedById.get(p.id) ?? p);
}

export interface CompressionResult {
  bytes: Uint8Array;
  originalBytes: number;
  finalBytes: number;
  hitTarget: boolean;
  presetLabel: string;
}

const COMPRESSION_PRESETS = [
  { label: "High Quality (150 DPI)", dpiScale: 1.9, jpegQuality: 0.78 },
  { label: "Balanced (125 DPI)", dpiScale: 1.65, jpegQuality: 0.66 },
  { label: "Compact (105 DPI)", dpiScale: 1.38, jpegQuality: 0.56 },
  { label: "Small Portal (90 DPI)", dpiScale: 1.18, jpegQuality: 0.45 },
  { label: "Maximum Shrink (78 DPI)", dpiScale: 1.02, jpegQuality: 0.36 },
];

export async function compressPdfToTargetMb(
  sources: Map<string, SourceAsset>,
  pages: PageRef[],
  targetMb: number,
  options: { grayscale: boolean; flatten: boolean },
  onProgress?: (label: string, pct: number) => void
): Promise<CompressionResult> {
  onProgress?.("Measuring current size…", 5);
  const losslessBytes = await buildPdfBytes(sources, pages, {
    flatten: options.flatten,
    rasterizeRedactedPage: (p) => rasterizePageForRedactionOrExport(sources, p, 2.0),
  });

  const targetBytes = targetMb * 1024 * 1024;
  const originalBytes = losslessBytes.byteLength;

  if (originalBytes <= targetBytes && !options.grayscale) {
    onProgress?.("Already under target size", 100);
    return {
      bytes: losslessBytes,
      originalBytes,
      finalBytes: originalBytes,
      hitTarget: true,
      presetLabel: "Lossless (already under target)",
    };
  }

  let bestBytes = losslessBytes;
  let bestLabel = "Lossless";

  for (let pIdx = 0; pIdx < COMPRESSION_PRESETS.length; pIdx++) {
    const preset = COMPRESSION_PRESETS[pIdx];
    const outDoc = await PDFDocument.create();

    for (let i = 0; i < pages.length; i++) {
      const page = pages[i];
      const effective = getEffectivePageSize(page);
      const pct = Math.round(
        10 + ((pIdx * pages.length + i + 1) / (COMPRESSION_PRESETS.length * pages.length)) * 85
      );
      onProgress?.(`${preset.label} — page ${i + 1}/${pages.length}`, pct);

      const raster = await rasterizePageForRedactionOrExport(sources, page, preset.dpiScale, {
        grayscale: options.grayscale,
        jpegQuality: preset.jpegQuality,
      });

      const outPage = outDoc.addPage([effective.widthPt, effective.heightPt]);
      const jpg = await outDoc.embedJpg(raster.bytes);
      outPage.drawImage(jpg, {
        x: 0,
        y: 0,
        width: effective.widthPt,
        height: effective.heightPt,
      });
    }

    const candidate = await outDoc.save({ useObjectStreams: true });
    if (candidate.byteLength < bestBytes.byteLength) {
      bestBytes = candidate;
      bestLabel = preset.label;
    }

    if (candidate.byteLength <= targetBytes) {
      onProgress?.("Target size reached", 100);
      return {
        bytes: candidate,
        originalBytes,
        finalBytes: candidate.byteLength,
        hitTarget: true,
        presetLabel: preset.label,
      };
    }
  }

  onProgress?.("Finished maximum compression", 100);
  return {
    bytes: bestBytes,
    originalBytes,
    finalBytes: bestBytes.byteLength,
    hitTarget: bestBytes.byteLength <= targetBytes,
    presetLabel: bestLabel,
  };
}

export interface RenderedPrintPage {
  id: string;
  url: string;
  isLandscape: boolean;
}

/** Rasterizes all pages with annotations, redactions, and rotations into object URLs for native print. */
export async function renderPagesForPrint(
  sources: Map<string, SourceAsset>,
  pages: PageRef[]
): Promise<RenderedPrintPage[]> {
  const dpiScale = getPrintDpiScale(pages.length);
  const { mime, quality } = getPrintImageFormat(pages.length);
  const rendered: RenderedPrintPage[] = [];
  const canvas = document.createElement("canvas");

  try {
    for (const page of pages) {
      const effective = getEffectivePageSize(page);
      const targetW = Math.max(1, Math.round(effective.widthPt * dpiScale));
      await renderBasePageToCanvas(sources, page, canvas, targetW);
      const ctx = canvas.getContext("2d");
      if (ctx) {
        await paintAnnotationsOnCanvas(ctx, page.annotations, canvas.width, canvas.height);
      }

      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error("Could not render print page image."))),
          mime,
          quality
        );
      });
      rendered.push({
        id: page.id,
        url: URL.createObjectURL(blob),
        isLandscape: isLandscapePage(effective.widthPt, effective.heightPt),
      });
      // Yield between pages so Chromium compositing stays responsive
      await new Promise<void>((r) => setTimeout(r, 0));
    }
    return rendered;
  } catch (err) {
    for (const item of rendered) {
      URL.revokeObjectURL(item.url);
    }
    throw err;
  }
}

/**
 * Extracts readable text from the active document (prioritizing the current
 * page first) up to maxChars so Live Voice can answer immediately on connect.
 */
export async function extractDocumentTextForAi(
  sources: Map<string, SourceAsset>,
  pages: PageRef[],
  currentPageNumber = 1,
  maxChars = 12_000
): Promise<string> {
  if (pages.length === 0 || maxChars <= 0) return "";
  const clampedCurrent = Math.max(1, Math.min(pages.length, Math.round(currentPageNumber || 1)));
  const orderedIndices: number[] = [clampedCurrent - 1];
  for (let i = 0; i < pages.length; i += 1) {
    if (i !== clampedCurrent - 1) orderedIndices.push(i);
  }

  const blocks: string[] = [];
  let totalLen = 0;

  for (const idx of orderedIndices) {
    if (totalLen >= maxChars) break;
    const pageRef = pages[idx];
    const source = sources.get(pageRef.sourceId);
    if (!source || source.kind !== "pdf" || pageRef.enhancedImageBytes) continue;
    try {
      const proxy = await getPdfProxy(source);
      const pdfPage = await proxy.getPage(pageRef.sourcePageIndex + 1);
      const content = await pdfPage.getTextContent();
      const lineText = content.items
        .map((item) => ("str" in item && typeof item.str === "string" ? item.str : ""))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      if (!lineText) continue;
      const header = `[Page ${idx + 1}] `;
      const remaining = maxChars - totalLen - header.length;
      if (remaining <= 20) break;
      const clipped = lineText.slice(0, remaining).trim();
      if (!clipped) break;
      const block = `${header}${clipped}`;
      blocks.push(block);
      totalLen += block.length + 1;
    } catch {
      // Skip image-only or unreadable pages gracefully
    }
  }

  return blocks.join("\n");
}

/**
 * Rebuilds all pages as clean rasterized JPEG pages inside a brand-new PDF,
 * permanently stripping embedded scripts, launch triggers, hidden files, links, and forms.
 */
export async function disarmPdfToSafeBytes(
  sources: Map<string, SourceAsset>,
  pages: PageRef[],
  onProgress?: (done: number, total: number) => void
): Promise<Uint8Array> {
  if (pages.length === 0) {
    throw new Error("No pages available to disarm.");
  }

  const dpiScale = pages.length <= 15 ? 2.0 : pages.length <= 40 ? 1.65 : 1.35;
  const outDoc = await PDFDocument.create();
  outDoc.setCreator("Egan PDF Safe Disarm");
  outDoc.setProducer("Egan PDF");

  for (let i = 0; i < pages.length; i += 1) {
    const page = pages[i];
    const effective = getEffectivePageSize(page);
    const raster = await rasterizePageForRedactionOrExport(sources, page, dpiScale, {
      jpegQuality: 0.88,
    });
    const jpgImg = await outDoc.embedJpg(raster.bytes);
    const outPage = outDoc.addPage([effective.widthPt, effective.heightPt]);
    outPage.drawImage(jpgImg, {
      x: 0,
      y: 0,
      width: effective.widthPt,
      height: effective.heightPt,
    });
    onProgress?.(i + 1, pages.length);
    await new Promise<void>((r) => setTimeout(r, 0));
  }

  return await outDoc.save();
}
