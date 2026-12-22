import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Building2,
  Calendar,
  Circle,
  ClipboardPaste,
  Copy,
  Eraser,
  EyeOff,
  FilePlus2,
  FolderOpen,
  Highlighter,
  Minus,
  MousePointer2,
  PenTool,
  Scissors,
  ShieldCheck,
  Square,
  Stamp,
  Trash2,
  Type,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { RecentFileEntry, SavedStamp } from "../../electron/types";
import { EGAN_TAB_DRAG_MIME } from "../lib/tabManager";
import type { ActiveTool, PageAnnotation, PageRef, SourceAsset } from "../types/pdf";
import { getEffectivePageSize, nextId } from "../lib/pdfEngine";
import type { PdfPageLink } from "../lib/pdfLinks";
import { extractPageLinks, renderBasePageToCanvas, renderTextLayerToDiv } from "../lib/pdfRender";
import {
  clampZoomScale,
  computeAnchoredScroll,
  computePinchZoomScale,
  computeWheelZoomScale,
} from "../lib/zoomMath";
import { RecentFilesList } from "./RecentFilesList";

const HIGHLIGHT_SWATCHES = [
  { label: "Yellow", color: "#fde047" },
  { label: "Green", color: "#86efac" },
  { label: "Pink", color: "#f9a8d4" },
  { label: "Blue", color: "#93c5fd" },
  { label: "Orange", color: "#fdba74" },
];

const SHAPE_SWATCHES = [
  { label: "Red", color: "#dc2626" },
  { label: "Blue", color: "#2563eb" },
  { label: "Green", color: "#16a34a" },
  { label: "Amber", color: "#d97706" },
  { label: "Dark", color: "#0f172a" },
];

const STROKE_OPTIONS = [
  { label: "Thin", value: 1.5 },
  { label: "Med", value: 2.5 },
  { label: "Bold", value: 4.5 },
];

const isMacPlatform =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
const MOD_KEY_LABEL = isMacPlatform ? "⌘" : "Ctrl+";

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return `rgba(220, 38, 38, ${alpha})`;
  const n = parseInt(clean, 16);
  if (Number.isNaN(n)) return `rgba(220, 38, 38, ${alpha})`;
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function computeSnappedEnd(
  tool: ActiveTool,
  startX: number,
  startY: number,
  currX: number,
  currY: number,
  shiftKey: boolean,
  aspectRatio: number
): { x2: number; y2: number } {
  if (!shiftKey) return { x2: currX, y2: currY };
  const dx = currX - startX;
  const dy = (currY - startY) * aspectRatio;
  if (tool === "line") {
    const angle = Math.atan2(dy, dx);
    const snappedAngle = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
    const len = Math.hypot(dx, dy);
    return {
      x2: Math.max(0, Math.min(1, startX + Math.cos(snappedAngle) * len)),
      y2: Math.max(0, Math.min(1, startY + (Math.sin(snappedAngle) * len) / aspectRatio)),
    };
  }
  if (tool === "rectangle" || tool === "circle") {
    const size = Math.max(Math.abs(dx), Math.abs(dy));
    return {
      x2: Math.max(0, Math.min(1, startX + (dx >= 0 ? size : -size))),
      y2: Math.max(0, Math.min(1, startY + (dy >= 0 ? size : -size) / aspectRatio)),
    };
  }
  return { x2: currX, y2: currY };
}

interface PageCanvasProps {
  page: PageRef;
  pageNumber: number;
  sources: Map<string, SourceAsset>;
  displayWidthPx: number;
  activeTool: ActiveTool;
  activeStamp: SavedStamp | null;
  highlightColor: string;
  shapeColor: string;
  shapeFilled: boolean;
  shapeStrokeWidth: number;
  selectedAnnId: string | null;
  onSelectAnn: (id: string | null) => void;
  onAddAnnotation: (pageId: string, ann: PageAnnotation) => void;
  onUpdateAnnotation: (pageId: string, annId: string, patch: Partial<PageAnnotation>) => void;
  onDeleteAnnotation: (pageId: string, annId: string) => void;
  onCopyAnnotation: (pageId: string, ann: PageAnnotation) => void;
  onOpenStampModal: () => void;
  disableLinks?: boolean;
  onActivateLink?: (page: PageRef, link: PdfPageLink) => void;
  registerPageEl: (pageNumber: number, el: HTMLDivElement | null) => void;
}

const PageCanvasView: React.FC<PageCanvasProps> = ({
  page,
  pageNumber,
  sources,
  displayWidthPx,
  activeTool,
  activeStamp,
  highlightColor,
  shapeColor,
  shapeFilled,
  shapeStrokeWidth,
  selectedAnnId,
  onSelectAnn,
  onAddAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onCopyAnnotation,
  onOpenStampModal,
  disableLinks = false,
  onActivateLink,
  registerPageEl,
}) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const editingInputRef = useRef<HTMLInputElement>(null);
  const didDragMoveRef = useRef(false);
  const wasSelectedOnDownRef = useRef(false);
  const linkDownPosRef = useRef<{ x: number; y: number } | null>(null);
  const [isVisible, setIsVisible] = useState(pageNumber <= 2);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [pageLinks, setPageLinks] = useState<PdfPageLink[]>([]);

  const [drawBox, setDrawBox] = useState<{
    startX: number;
    startY: number;
    currX: number;
    currY: number;
    shiftKey: boolean;
  } | null>(null);

  const [dragMove, setDragMove] = useState<{
    annId: string;
    isLine: boolean;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    origX2?: number;
    origY2?: number;
  } | null>(null);

  const [resizeDrag, setResizeDrag] = useState<{
    annId: string;
    startClientX: number;
    startClientY: number;
    origWidth: number;
    origHeight: number;
  } | null>(null);

  const [editingAnnId, setEditingAnnId] = useState<string | null>(null);

  useEffect(() => {
    if (!editingAnnId) return;
    const raf = requestAnimationFrame(() => {
      editingInputRef.current?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [editingAnnId]);

  const eff = getEffectivePageSize(page);
  const displayHeightPx = Math.round((displayWidthPx * eff.heightPt) / eff.widthPt);

  useEffect(() => {
    registerPageEl(pageNumber, wrapperRef.current);
    return () => registerPageEl(pageNumber, null);
  }, [pageNumber, registerPageEl]);

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setIsVisible(true);
        }
      },
      { rootMargin: "700px 0px" }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const [settledWidthPx, setSettledWidthPx] = useState(() => Math.round(displayWidthPx));
  const lastContentSigRef = useRef("");
  const contentSig = `${page.id}-${page.sourceId}-${page.sourcePageIndex}-${page.baseRotation}-${page.rotationDelta}-${page.enhancedImageBytes?.byteLength ?? 0}`;

  useEffect(() => {
    const target = Math.round(displayWidthPx);
    if (lastContentSigRef.current !== contentSig) {
      lastContentSigRef.current = contentSig;
      setSettledWidthPx(target);
      return;
    }
    if (target === settledWidthPx) return;
    const t = window.setTimeout(() => setSettledWidthPx(target), 110);
    return () => window.clearTimeout(t);
  }, [contentSig, displayWidthPx, settledWidthPx]);

  const settledHeightPx = Math.round((settledWidthPx * eff.heightPt) / Math.max(1, eff.widthPt));
  const renderKey = `${contentSig}-${settledWidthPx}`;

  useEffect(() => {
    if (!isVisible) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    let cancelTask: (() => void) | null = null;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.2);

    setRenderError(null);
    (async () => {
      try {
        await renderBasePageToCanvas(sources, page, canvas, Math.round(settledWidthPx * dpr), {
          isCancelled: () => cancelled,
          onCancelReady: (fn) => {
            cancelTask = fn;
          },
        });
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : String(err);
          if (!/RenderingCancelledException/i.test(msg)) {
            setRenderError(msg);
          }
        }
      }
    })();

    return () => {
      cancelled = true;
      cancelTask?.();
    };
  }, [isVisible, renderKey, sources, page, settledWidthPx]);

  useEffect(() => {
    const container = textLayerRef.current;
    if (!container) return;
    if (!isVisible || page.enhancedImageBytes) {
      container.replaceChildren();
      return;
    }
    const source = sources.get(page.sourceId);
    let cancelled = false;
    void renderTextLayerToDiv(source, page, container, settledWidthPx, settledHeightPx, {
      isCancelled: () => cancelled,
    }).catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [isVisible, renderKey, sources, page, settledWidthPx, settledHeightPx]);

  useEffect(() => {
    if (!isVisible || disableLinks || page.enhancedImageBytes) {
      setPageLinks([]);
      return;
    }
    const source = sources.get(page.sourceId);
    let cancelled = false;
    void extractPageLinks(source, page, { isCancelled: () => cancelled })
      .then((links) => {
        if (!cancelled) setPageLinks(links);
      })
      .catch(() => {
        if (!cancelled) setPageLinks([]);
      });
    return () => {
      cancelled = true;
    };
  }, [isVisible, disableLinks, renderKey, sources, page]);

  const toNorm = (clientX: number, clientY: number) => {
    const rect = wrapperRef.current!.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
    };
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const isPageSurface =
      e.target === e.currentTarget ||
      Boolean(textLayerRef.current && textLayerRef.current.contains(e.target as Node));
    if (!isPageSurface) return;

    onSelectAnn(null);
    const pt = toNorm(e.clientX, e.clientY);

    if (
      activeTool === "whiteout" ||
      activeTool === "redact" ||
      activeTool === "highlight" ||
      activeTool === "line" ||
      activeTool === "rectangle" ||
      activeTool === "circle"
    ) {
      setDrawBox({
        startX: pt.x,
        startY: pt.y,
        currX: pt.x,
        currY: pt.y,
        shiftKey: e.shiftKey,
      });
      return;
    }

    if (activeTool === "text") {
      e.preventDefault();
      const id = nextId("ann");
      onAddAnnotation(page.id, {
        id,
        kind: "text",
        x: Math.min(pt.x, 0.78),
        y: Math.min(pt.y, 0.94),
        width: 0.28,
        height: 0.042,
        text: "",
        fontSize: 12,
        color: "#0f172a",
      });
      onSelectAnn(id);
      setEditingAnnId(id);
      return;
    }

    if (activeTool === "date") {
      const today = new Date().toLocaleDateString("en-US");
      const id = nextId("ann");
      onAddAnnotation(page.id, {
        id,
        kind: "date",
        x: Math.min(pt.x, 0.84),
        y: Math.min(pt.y, 0.95),
        width: 0.16,
        height: 0.035,
        text: today,
        fontSize: 12,
        color: "#0f172a",
      });
      onSelectAnn(id);
      return;
    }

    if (activeTool === "stamp") {
      if (!activeStamp) {
        onOpenStampModal();
        return;
      }
      const id = nextId("ann");
      const w = activeStamp.kind === "initials" ? 0.11 : 0.22;
      const h = activeStamp.kind === "text" ? 0.05 : 0.075;
      onAddAnnotation(page.id, {
        id,
        kind: activeStamp.kind === "text" ? "stamp" : "signature",
        x: Math.max(0, Math.min(pt.x - w / 2, 1 - w)),
        y: Math.max(0, Math.min(pt.y - h / 2, 1 - h)),
        width: w,
        height: h,
        imageDataUrl: activeStamp.imageDataUrl,
        text: activeStamp.text,
        color: activeStamp.color,
      });
      onSelectAnn(id);
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (drawBox) {
      const pt = toNorm(e.clientX, e.clientY);
      setDrawBox((prev) =>
        prev ? { ...prev, currX: pt.x, currY: pt.y, shiftKey: e.shiftKey } : null
      );
    } else if (resizeDrag) {
      const rect = wrapperRef.current!.getBoundingClientRect();
      const dx = (e.clientX - resizeDrag.startClientX) / rect.width;
      const dy = (e.clientY - resizeDrag.startClientY) / rect.height;
      onUpdateAnnotation(page.id, resizeDrag.annId, {
        width: Math.max(0.015, Math.min(0.95, resizeDrag.origWidth + dx)),
        height: Math.max(0.01, Math.min(0.95, resizeDrag.origHeight + dy)),
      });
    } else if (dragMove) {
      if (
        Math.abs(e.clientX - dragMove.startClientX) > 3 ||
        Math.abs(e.clientY - dragMove.startClientY) > 3
      ) {
        didDragMoveRef.current = true;
      }
      const rect = wrapperRef.current!.getBoundingClientRect();
      const dx = (e.clientX - dragMove.startClientX) / rect.width;
      const dy = (e.clientY - dragMove.startClientY) / rect.height;
      if (dragMove.isLine && dragMove.origX2 !== undefined && dragMove.origY2 !== undefined) {
        onUpdateAnnotation(page.id, dragMove.annId, {
          x: Math.max(0, Math.min(1, dragMove.origX + dx)),
          y: Math.max(0, Math.min(1, dragMove.origY + dy)),
          x2: Math.max(0, Math.min(1, dragMove.origX2 + dx)),
          y2: Math.max(0, Math.min(1, dragMove.origY2 + dy)),
        });
      } else {
        onUpdateAnnotation(page.id, dragMove.annId, {
          x: Math.max(0, Math.min(0.95, dragMove.origX + dx)),
          y: Math.max(0, Math.min(0.95, dragMove.origY + dy)),
        });
      }
    }
  };

  const handleMouseUp = () => {
    if (drawBox) {
      const aspect = displayHeightPx / Math.max(1, displayWidthPx);
      const { x2, y2 } = computeSnappedEnd(
        activeTool,
        drawBox.startX,
        drawBox.startY,
        drawBox.currX,
        drawBox.currY,
        drawBox.shiftKey,
        aspect
      );
      const x = Math.min(drawBox.startX, x2);
      const y = Math.min(drawBox.startY, y2);
      const width = Math.abs(x2 - drawBox.startX);
      const height = Math.abs(y2 - drawBox.startY);
      setDrawBox(null);

      if (activeTool === "line") {
        if (Math.hypot(x2 - drawBox.startX, y2 - drawBox.startY) > 0.012) {
          const id = nextId("ann");
          onAddAnnotation(page.id, {
            id,
            kind: "line",
            x: drawBox.startX,
            y: drawBox.startY,
            x2,
            y2,
            width,
            height,
            color: shapeColor,
            strokeWidth: shapeStrokeWidth,
          });
          onSelectAnn(id);
        }
      } else if (activeTool === "highlight") {
        if (width > 0.008 && height > 0.006) {
          const id = nextId("ann");
          onAddAnnotation(page.id, {
            id,
            kind: "highlight",
            x,
            y,
            width,
            height,
            color: highlightColor,
            opacity: 0.42,
          });
          onSelectAnn(id);
        }
      } else if (activeTool === "rectangle" || activeTool === "circle") {
        if (width > 0.01 && height > 0.01) {
          const id = nextId("ann");
          onAddAnnotation(page.id, {
            id,
            kind: activeTool,
            x,
            y,
            width,
            height,
            color: shapeColor,
            filled: shapeFilled,
            fillColor: shapeColor,
            opacity: 0.22,
            strokeWidth: shapeStrokeWidth,
          });
          onSelectAnn(id);
        }
      } else if (width > 0.015 && height > 0.01) {
        const id = nextId("ann");
        onAddAnnotation(page.id, {
          id,
          kind: activeTool === "redact" ? "redact" : "whiteout",
          x,
          y,
          width,
          height,
        });
        onSelectAnn(id);
      }
    }
    if (dragMove) setDragMove(null);
    if (resizeDrag) setResizeDrag(null);
  };

  const isDrawTool =
    activeTool === "whiteout" ||
    activeTool === "redact" ||
    activeTool === "highlight" ||
    activeTool === "line" ||
    activeTool === "rectangle" ||
    activeTool === "circle" ||
    activeTool === "text" ||
    activeTool === "date" ||
    activeTool === "stamp";

  const lineAnnotations = page.annotations.filter((a) => a.kind === "line");
  const boxAnnotations = page.annotations.filter((a) => a.kind !== "line");
  const strokePxScale = displayWidthPx / 612;

  return (
    <div
      ref={wrapperRef}
      data-page-number={pageNumber}
      style={{ width: displayWidthPx, height: displayHeightPx }}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      className={`relative mx-auto bg-white shadow-[0_12px_32px_-12px_rgba(12,31,51,0.28)] ring-1 ring-[#cfc4b3] overflow-hidden shrink-0 ${
        isDrawTool ? "cursor-crosshair" : ""
      }`}
    >
      <canvas ref={canvasRef} className="w-full h-full block pointer-events-none" />

      <div
        ref={textLayerRef}
        className={`egan-text-layer${activeTool !== "select" ? " is-disabled" : ""}`}
        style={{
          width: settledWidthPx,
          height: settledHeightPx,
          transform:
            settledWidthPx > 0 && Math.abs(displayWidthPx - settledWidthPx) > 0.5
              ? `scale(${displayWidthPx / settledWidthPx})`
              : undefined,
          transformOrigin: "0 0",
        }}
      />

      {/* Clickable PDF Hyperlinks Overlay (external web URLs & internal page jumps) */}
      {!disableLinks && activeTool === "select" && pageLinks.length > 0 && onActivateLink && (
        <div className="absolute inset-0 pointer-events-none z-[4]">
          {pageLinks.map((link) => (
            <button
              key={link.id}
              type="button"
              style={{
                left: `${link.x * 100}%`,
                top: `${link.y * 100}%`,
                width: `${link.width * 100}%`,
                height: `${link.height * 100}%`,
              }}
              title={link.label}
              aria-label={link.label}
              onMouseDown={(e) => {
                if (e.button === 0) {
                  linkDownPosRef.current = { x: e.clientX, y: e.clientY };
                }
              }}
              onClick={(e) => {
                e.stopPropagation();
                const down = linkDownPosRef.current;
                linkDownPosRef.current = null;
                if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
                if (window.getSelection()?.toString().trim()) return;
                onActivateLink(page, link);
              }}
              className="absolute pointer-events-auto cursor-pointer bg-transparent hover:bg-[#c4a265]/25 hover:ring-1 hover:ring-[#0c1f33]/45 focus:outline-none focus:ring-2 focus:ring-[#c4a265] transition-colors"
            />
          ))}
        </div>
      )}

      {/* SVG Layer for Lines */}
      {(lineAnnotations.length > 0 || (drawBox && activeTool === "line")) && (
        <svg
          width={displayWidthPx}
          height={displayHeightPx}
          viewBox={`0 0 ${displayWidthPx} ${displayHeightPx}`}
          className="absolute inset-0 pointer-events-none z-10"
        >
          {lineAnnotations.map((ann) => {
            const x1 = ann.x * displayWidthPx;
            const y1 = ann.y * displayHeightPx;
            const x2 = (ann.x2 ?? ann.x + ann.width) * displayWidthPx;
            const y2 = (ann.y2 ?? ann.y + ann.height) * displayHeightPx;
            const isSel = ann.id === selectedAnnId;
            const sw = Math.max(1.5, (ann.strokeWidth ?? 2.5) * strokePxScale);
            return (
              <g key={ann.id} className="pointer-events-auto cursor-move">
                {isSel && (
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke="#a67c3d"
                    strokeWidth={sw + 6}
                    strokeLinecap="round"
                    strokeOpacity={0.45}
                  />
                )}
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={ann.color || "#dc2626"}
                  strokeWidth={sw}
                  strokeLinecap="round"
                />
                {/* Wide invisible hit target for easy dragging/selection */}
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke="transparent"
                  strokeWidth={14}
                  onMouseDown={(e) => {
                    if (e.button !== 0) {
                      e.stopPropagation();
                      onSelectAnn(ann.id);
                      return;
                    }
                    e.stopPropagation();
                    onSelectAnn(ann.id);
                    setDragMove({
                      annId: ann.id,
                      isLine: true,
                      startClientX: e.clientX,
                      startClientY: e.clientY,
                      origX: ann.x,
                      origY: ann.y,
                      origX2: ann.x2 ?? ann.x + ann.width,
                      origY2: ann.y2 ?? ann.y + ann.height,
                    });
                  }}
                />
              </g>
            );
          })}

          {drawBox && activeTool === "line" && (() => {
            const aspect = displayHeightPx / Math.max(1, displayWidthPx);
            const snapped = computeSnappedEnd(
              "line",
              drawBox.startX,
              drawBox.startY,
              drawBox.currX,
              drawBox.currY,
              drawBox.shiftKey,
              aspect
            );
            return (
              <line
                x1={drawBox.startX * displayWidthPx}
                y1={drawBox.startY * displayHeightPx}
                x2={snapped.x2 * displayWidthPx}
                y2={snapped.y2 * displayHeightPx}
                stroke={shapeColor}
                strokeWidth={Math.max(1.5, shapeStrokeWidth * strokePxScale)}
                strokeLinecap="round"
              />
            );
          })()}
        </svg>
      )}

      {/* Copy & Delete buttons for selected line */}
      {lineAnnotations
        .filter((a) => a.id === selectedAnnId)
        .map((ann) => {
          const midX = ((ann.x + (ann.x2 ?? ann.x)) / 2) * 100;
          const midY = ((ann.y + (ann.y2 ?? ann.y)) / 2) * 100;
          return (
            <div
              key={`actions-${ann.id}`}
              style={{ left: `${midX}%`, top: `${midY}%` }}
              onMouseDown={(e) => e.stopPropagation()}
              className="absolute -translate-x-1/2 -translate-y-1/2 z-20 flex items-center gap-1"
            >
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onCopyAnnotation(page.id, ann);
                }}
                className="w-5 h-5 rounded-full bg-[#0c1f33] text-[#fffaf3] border border-[#c4a265] flex items-center justify-center shadow cursor-pointer"
                title="Copy line (⌘C)"
              >
                <Copy className="w-2.5 h-2.5" />
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteAnnotation(page.id, ann.id);
                }}
                className="w-5 h-5 rounded-full bg-[#8f3d32] text-[#fffaf3] flex items-center justify-center shadow cursor-pointer"
                title="Remove line"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          );
        })}

      {renderError && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#f6f1e8] p-6 text-center">
          <div className="max-w-sm space-y-1 text-[#1c1915]">
            <p className="text-xs font-semibold text-[#8f3d32]">
              Could not render Page {pageNumber}
            </p>
            <p className="text-[11px] text-[#6b6459] break-words">{renderError}</p>
          </div>
        </div>
      )}

      {/* Interactive Box Annotations Overlay */}
      {boxAnnotations.map((ann) => {
        const isSel = ann.id === selectedAnnId;
        const isEditing = ann.id === editingAnnId;
        const boxStrokePx = Math.max(1.5, (ann.strokeWidth ?? 2.5) * strokePxScale);
        const resizable =
          ann.kind === "highlight" ||
          ann.kind === "rectangle" ||
          ann.kind === "circle" ||
          ann.kind === "whiteout" ||
          ann.kind === "redact" ||
          ann.kind === "text" ||
          ann.kind === "date" ||
          ann.kind === "stamp" ||
          ann.kind === "signature";

        return (
          <div
            key={ann.id}
            style={{
              left: `${ann.x * 100}%`,
              top: `${ann.y * 100}%`,
              width: `${ann.width * 100}%`,
              height: `${ann.height * 100}%`,
            }}
            onMouseDown={(e) => {
              e.stopPropagation();
              if (e.button !== 0) {
                onSelectAnn(ann.id);
                return;
              }
              if (isEditing) return;
              didDragMoveRef.current = false;
              wasSelectedOnDownRef.current = isSel;
              onSelectAnn(ann.id);
              setDragMove({
                annId: ann.id,
                isLine: false,
                startClientX: e.clientX,
                startClientY: e.clientY,
                origX: ann.x,
                origY: ann.y,
              });
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (
                (ann.kind === "text" || ann.kind === "date") &&
                !isEditing &&
                !didDragMoveRef.current &&
                (activeTool === "text" ||
                  wasSelectedOnDownRef.current ||
                  !(ann.text || "").trim())
              ) {
                setEditingAnnId(ann.id);
              }
            }}
            onDoubleClick={(e) => {
              if (ann.kind === "text" || ann.kind === "date") {
                e.stopPropagation();
                setEditingAnnId(ann.id);
              }
            }}
            className={`absolute group z-10 ${isEditing ? "cursor-text" : "cursor-move"} ${
              isSel ? "ring-2 ring-[#a67c3d] ring-offset-1" : ""
            }`}
          >
            {ann.kind === "whiteout" && (
              <div className="w-full h-full bg-white border border-[#cfc4b3]/70" />
            )}

            {ann.kind === "highlight" && (
              <div
                style={{
                  backgroundColor: ann.color || "#fde047",
                  opacity: ann.opacity ?? 0.42,
                }}
                className="w-full h-full mix-blend-multiply"
              />
            )}

            {ann.kind === "rectangle" && (
              <div
                style={{
                  borderColor: ann.color || "#dc2626",
                  borderWidth: `${boxStrokePx}px`,
                  borderStyle: "solid",
                  backgroundColor: ann.filled
                    ? hexToRgba(ann.fillColor || ann.color || "#dc2626", ann.opacity ?? 0.22)
                    : "transparent",
                }}
                className="w-full h-full box-border"
              />
            )}

            {ann.kind === "circle" && (
              <svg className="w-full h-full overflow-visible block pointer-events-none">
                <ellipse
                  cx="50%"
                  cy="50%"
                  rx="50%"
                  ry="50%"
                  stroke={ann.color || "#dc2626"}
                  strokeWidth={boxStrokePx}
                  fill={ann.filled ? ann.fillColor || ann.color || "#dc2626" : "none"}
                  fillOpacity={ann.filled ? ann.opacity ?? 0.22 : 0}
                />
              </svg>
            )}

            {ann.kind === "redact" && (
              <div className="w-full h-full bg-black flex items-center justify-center">
                <span className="text-[9px] font-semibold tracking-wider text-rose-400/80 uppercase select-none">
                  Redacted
                </span>
              </div>
            )}

            {(ann.kind === "text" || ann.kind === "date") &&
              (isEditing ? (
                <input
                  ref={editingInputRef}
                  autoFocus
                  type="text"
                  value={ann.text ?? ""}
                  placeholder="Type here…"
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    const minW = Math.min(
                      1 - ann.x - 0.01,
                      Math.max(
                        ann.width,
                        (nextVal.length + 2) * 0.011 * ((ann.fontSize ?? 12) / 12)
                      )
                    );
                    onUpdateAnnotation(page.id, ann.id, { text: nextVal, width: minW });
                  }}
                  onBlur={() => {
                    setEditingAnnId(null);
                    if (ann.kind === "text" && !(ann.text ?? "").trim()) {
                      onDeleteAnnotation(page.id, ann.id);
                    }
                  }}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === "Enter" || e.key === "Escape") {
                      e.preventDefault();
                      setEditingAnnId(null);
                      if (ann.kind === "text" && !(ann.text ?? "").trim()) {
                        onDeleteAnnotation(page.id, ann.id);
                      }
                    }
                  }}
                  style={{
                    fontSize: `${Math.max(12, ((ann.fontSize ?? 12) / 612) * displayWidthPx)}px`,
                    minHeight: "26px",
                  }}
                  className="w-full h-full bg-white/95 text-[#1c1915] placeholder:text-[#6b6459] px-1.5 border border-[#a67c3d] outline-none select-text cursor-text shadow-sm"
                />
              ) : (
                <div
                  style={{
                    fontSize: `${Math.max(10, ((ann.fontSize ?? 12) / 612) * displayWidthPx)}px`,
                    color: ann.color || "#0f172a",
                  }}
                  className="w-full h-full px-0.5 leading-tight whitespace-nowrap select-none"
                  title="Click to edit text"
                >
                  {ann.text || "Click to edit"}
                </div>
              ))}

            {(ann.kind === "stamp" || ann.kind === "signature") &&
              (ann.imageDataUrl ? (
                <img
                  src={ann.imageDataUrl}
                  alt="Signature"
                  draggable={false}
                  className="w-full h-full object-contain pointer-events-none"
                />
              ) : (
                <div
                  style={{ color: ann.color || "#b91c1c", borderColor: ann.color || "#b91c1c" }}
                  className="w-full h-full border-2 rounded flex items-center justify-center font-bold text-xs tracking-wider select-none"
                >
                  {ann.text}
                </div>
              ))}

            {isSel && (
              <>
                <button
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onCopyAnnotation(page.id, ann);
                  }}
                  className="absolute -top-3 right-3 z-20 w-5 h-5 rounded-full bg-[#0c1f33] text-[#fffaf3] border border-[#c4a265] flex items-center justify-center shadow cursor-pointer"
                  title="Copy markup (⌘C)"
                >
                  <Copy className="w-2.5 h-2.5" />
                </button>
                <button
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteAnnotation(page.id, ann.id);
                  }}
                  className="absolute -top-3 -right-3 z-20 w-5 h-5 rounded-full bg-[#8f3d32] text-[#fffaf3] flex items-center justify-center shadow cursor-pointer"
                  title="Remove"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
                {resizable && (
                  <div
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      setResizeDrag({
                        annId: ann.id,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        origWidth: ann.width,
                        origHeight: ann.height,
                      });
                    }}
                    title="Drag to resize"
                    className="absolute -bottom-1.5 -right-1.5 w-3.5 h-3.5 bg-[#0c1f33] border border-[#c4a265] shadow cursor-nwse-resize"
                  />
                )}
              </>
            )}
          </div>
        );
      })}

      {/* Live drag preview for highlight, shapes, whiteout, and redact */}
      {drawBox &&
        activeTool !== "line" &&
        (() => {
          const aspect = displayHeightPx / Math.max(1, displayWidthPx);
          const snapped = computeSnappedEnd(
            activeTool,
            drawBox.startX,
            drawBox.startY,
            drawBox.currX,
            drawBox.currY,
            drawBox.shiftKey,
            aspect
          );
          const leftPct = Math.min(drawBox.startX, snapped.x2) * 100;
          const topPct = Math.min(drawBox.startY, snapped.y2) * 100;
          const widthPct = Math.abs(snapped.x2 - drawBox.startX) * 100;
          const heightPct = Math.abs(snapped.y2 - drawBox.startY) * 100;

          if (activeTool === "highlight") {
            return (
              <div
                style={{
                  left: `${leftPct}%`,
                  top: `${topPct}%`,
                  width: `${widthPct}%`,
                  height: `${heightPct}%`,
                  backgroundColor: highlightColor,
                  opacity: 0.42,
                }}
                className="absolute pointer-events-none mix-blend-multiply"
              />
            );
          }

          if (activeTool === "rectangle") {
            return (
              <div
                style={{
                  left: `${leftPct}%`,
                  top: `${topPct}%`,
                  width: `${widthPct}%`,
                  height: `${heightPct}%`,
                  borderColor: shapeColor,
                  borderWidth: `${Math.max(1.5, shapeStrokeWidth * strokePxScale)}px`,
                  borderStyle: "solid",
                  backgroundColor: shapeFilled ? hexToRgba(shapeColor, 0.22) : "transparent",
                }}
                className="absolute pointer-events-none box-border"
              />
            );
          }

          if (activeTool === "circle") {
            return (
              <svg
                style={{
                  left: `${leftPct}%`,
                  top: `${topPct}%`,
                  width: `${widthPct}%`,
                  height: `${heightPct}%`,
                }}
                className="absolute pointer-events-none overflow-visible"
              >
                <ellipse
                  cx="50%"
                  cy="50%"
                  rx="50%"
                  ry="50%"
                  stroke={shapeColor}
                  strokeWidth={Math.max(1.5, shapeStrokeWidth * strokePxScale)}
                  fill={shapeFilled ? shapeColor : "none"}
                  fillOpacity={shapeFilled ? 0.22 : 0}
                />
              </svg>
            );
          }

          return (
            <div
              style={{
                left: `${leftPct}%`,
                top: `${topPct}%`,
                width: `${widthPct}%`,
                height: `${heightPct}%`,
              }}
              className={`absolute pointer-events-none border-2 ${
                activeTool === "redact"
                  ? "bg-black/75 border-[#8f3d32]"
                  : "bg-white/90 border-[#a67c3d]"
              }`}
            />
          );
        })()}

      {/* Subtle page badge */}
      <div className="absolute bottom-2 right-2 px-2 py-0.5 bg-[#0c1f33]/85 text-[10px] font-medium text-[#fffaf3] border border-[#c4a265]/40 pointer-events-none">
        {pageNumber}
      </div>
    </div>
  );
};

interface ContinuousViewerProps {
  pages: PageRef[];
  sources: Map<string, SourceAsset>;
  zoomMode: "fit-width" | "custom";
  customZoomScale: number;
  currentPageNumber: number;
  showAnnotateBar: boolean;
  activeTool: ActiveTool;
  activeStamp: SavedStamp | null;
  flattenOnSave: boolean;
  onSetActiveTool: (tool: ActiveTool) => void;
  onToggleFlattenOnSave: () => void;
  onOpenStampModal: () => void;
  onCurrentPageChange: (pageNumber: number) => void;
  onAddAnnotation: (pageId: string, ann: PageAnnotation) => void;
  onUpdateAnnotation: (pageId: string, annId: string, patch: Partial<PageAnnotation>) => void;
  onDeleteAnnotation: (pageId: string, annId: string) => void;
  selectedAnnId: string | null;
  onSelectAnn: (id: string | null) => void;
  onCopyAnnotation: (pageId: string, ann: PageAnnotation) => void;
  canCopySelection?: boolean;
  canCutSelection?: boolean;
  onCopySelected?: () => void;
  onCutSelected?: () => void;
  onPasteOntoPage: () => void;
  onOpenFile: () => void;
  onOpenEncompass: () => void;
  recentFiles: RecentFileEntry[];
  onOpenRecent: (filePath: string) => void;
  onClearRecents: () => void;
  onDroppedFiles: (files: FileList) => void;
  onDroppedTab?: (tabId: string) => void;
  scrollToPageSignal: { pageNumber: number; seq: number } | null;
  onZoomChange?: (nextScale: number) => void;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onFitWidth?: () => void;
  onEffectiveFitScaleChange?: (fitScale: number) => void;
  disableLinks?: boolean;
  onJumpToPage?: (pageNumber: number) => void;
  onOpenExternalLink?: (link: PdfPageLink) => void;
}

export const ContinuousViewer: React.FC<ContinuousViewerProps> = ({
  pages,
  sources,
  zoomMode,
  customZoomScale,
  showAnnotateBar,
  activeTool,
  activeStamp,
  flattenOnSave,
  onSetActiveTool,
  onToggleFlattenOnSave,
  onOpenStampModal,
  onCurrentPageChange,
  onAddAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  selectedAnnId,
  onSelectAnn,
  onCopyAnnotation,
  canCopySelection = false,
  canCutSelection = false,
  onCopySelected,
  onCutSelected,
  onPasteOntoPage,
  onOpenFile,
  onOpenEncompass,
  recentFiles,
  onOpenRecent,
  onClearRecents,
  onDroppedFiles,
  onDroppedTab,
  scrollToPageSignal,
  onZoomChange,
  onZoomIn,
  onZoomOut,
  onFitWidth,
  onEffectiveFitScaleChange,
  disableLinks = false,
  onJumpToPage,
  onOpenExternalLink,
}) => {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const pageElMapRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const [containerWidth, setContainerWidth] = useState(900);
  const [dragKind, setDragKind] = useState<"files" | "tab" | null>(null);
  const [highlightColor, setHighlightColor] = useState("#fde047");
  const [shapeColor, setShapeColor] = useState("#dc2626");
  const [shapeFilled, setShapeFilled] = useState(false);
  const [shapeStrokeWidth, setShapeStrokeWidth] = useState(2.5);

  const firstPage = pages[0];
  const fitWidthPx = Math.max(360, Math.min(1180, containerWidth - 64));
  const fitScale = firstPage
    ? clampZoomScale(fitWidthPx / Math.max(1, getEffectivePageSize(firstPage).widthPt * 1.333))
    : 1;
  const effectiveScale = zoomMode === "fit-width" ? fitScale : clampZoomScale(customZoomScale);

  const effectiveScaleRef = useRef(effectiveScale);
  effectiveScaleRef.current = effectiveScale;
  const onZoomChangeRef = useRef(onZoomChange);
  onZoomChangeRef.current = onZoomChange;
  const pendingAnchorRef = useRef<{
    focalX: number;
    focalY: number;
    oldScale: number;
    newScale: number;
  } | null>(null);
  const touchPinchRef = useRef<{ startDist: number; startScale: number } | null>(null);

  useEffect(() => {
    onEffectiveFitScaleChange?.(fitScale);
  }, [fitScale, onEffectiveFitScaleChange]);

  useLayoutEffect(() => {
    const pending = pendingAnchorRef.current;
    const container = scrollContainerRef.current;
    if (!pending || !container) return;
    pendingAnchorRef.current = null;
    const anchored = computeAnchoredScroll({
      scrollLeft: container.scrollLeft,
      scrollTop: container.scrollTop,
      focalX: pending.focalX,
      focalY: pending.focalY,
      oldScale: pending.oldScale,
      newScale: pending.newScale,
    });
    container.scrollLeft = anchored.scrollLeft;
    container.scrollTop = anchored.scrollTop;
  }, [effectiveScale]);

  // Trackpad pinch-to-zoom (Ctrl+Wheel on macOS/Windows trackpads & Ctrl/Cmd+Mouse Wheel) + Touchscreen pinch
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container || pages.length === 0) return;

    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      if (!onZoomChangeRef.current) return;
      e.preventDefault();
      const oldScale = effectiveScaleRef.current;
      const nextScale = computeWheelZoomScale(oldScale, e.deltaY);
      if (nextScale === oldScale) return;
      const rect = container.getBoundingClientRect();
      pendingAnchorRef.current = {
        focalX: e.clientX - rect.left,
        focalY: e.clientY - rect.top,
        oldScale,
        newScale: nextScale,
      };
      onZoomChangeRef.current(nextScale);
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        const dx = e.touches[1].clientX - e.touches[0].clientX;
        const dy = e.touches[1].clientY - e.touches[0].clientY;
        touchPinchRef.current = {
          startDist: Math.hypot(dx, dy),
          startScale: effectiveScaleRef.current,
        };
      } else {
        touchPinchRef.current = null;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      const pinch = touchPinchRef.current;
      if (!pinch || e.touches.length !== 2 || !onZoomChangeRef.current) return;
      e.preventDefault();
      const dx = e.touches[1].clientX - e.touches[0].clientX;
      const dy = e.touches[1].clientY - e.touches[0].clientY;
      const dist = Math.hypot(dx, dy);
      const oldScale = effectiveScaleRef.current;
      const nextScale = computePinchZoomScale(pinch.startScale, pinch.startDist, dist);
      if (nextScale === oldScale) return;
      const rect = container.getBoundingClientRect();
      const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2 - rect.left;
      const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2 - rect.top;
      pendingAnchorRef.current = {
        focalX: midX,
        focalY: midY,
        oldScale,
        newScale: nextScale,
      };
      onZoomChangeRef.current(nextScale);
    };

    const onTouchEnd = () => {
      touchPinchRef.current = null;
    };

    container.addEventListener("wheel", onWheel, { passive: false });
    container.addEventListener("touchstart", onTouchStart, { passive: true });
    container.addEventListener("touchmove", onTouchMove, { passive: false });
    container.addEventListener("touchend", onTouchEnd, { passive: true });
    container.addEventListener("touchcancel", onTouchEnd, { passive: true });
    return () => {
      container.removeEventListener("wheel", onWheel);
      container.removeEventListener("touchstart", onTouchStart);
      container.removeEventListener("touchmove", onTouchMove);
      container.removeEventListener("touchend", onTouchEnd);
      container.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [pages.length]);

  const selectedAnnInfo = React.useMemo(() => {
    if (!selectedAnnId) return null;
    for (const p of pages) {
      const ann = p.annotations.find((a) => a.id === selectedAnnId);
      if (ann) return { pageId: p.id, ann };
    }
    return null;
  }, [pages, selectedAnnId]);

  const registerPageEl = useCallback((pageNum: number, el: HTMLDivElement | null) => {
    if (el) pageElMapRef.current.set(pageNum, el);
    else pageElMapRef.current.delete(pageNum);
  }, []);

  const scrollPageIntoContainer = useCallback((el: HTMLElement, behavior: ScrollBehavior = "smooth") => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const containerRect = container.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    const targetTop = Math.max(0, container.scrollTop + (elRect.top - containerRect.top) - 16);
    container.scrollTo({ top: targetTop, behavior });
  }, []);

  const handleActivatePageLink = useCallback(
    (sourcePage: PageRef, link: PdfPageLink) => {
      if (link.kind === "internal" && typeof link.targetSourcePageIndex === "number") {
        let targetIdx = pages.findIndex(
          (p) =>
            p.sourceId === sourcePage.sourceId &&
            p.sourcePageIndex === link.targetSourcePageIndex
        );
        if (targetIdx < 0 && link.targetSourcePageIndex >= 0 && link.targetSourcePageIndex < pages.length) {
          targetIdx = link.targetSourcePageIndex;
        }
        if (targetIdx >= 0) {
          const targetPageNumber = targetIdx + 1;
          onJumpToPage?.(targetPageNumber);
          const el = pageElMapRef.current.get(targetPageNumber);
          if (el) {
            scrollPageIntoContainer(el, "smooth");
          }
        }
        return;
      }
      onOpenExternalLink?.(link);
    },
    [pages, onJumpToPage, onOpenExternalLink, scrollPageIntoContainer]
  );

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w && w > 100) setContainerWidth(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Track visible page in continuous scroll
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container || pages.length === 0) return;

    const handleScroll = () => {
      const containerTop = container.getBoundingClientRect().top;
      let bestPage = 1;
      let bestDist = Infinity;

      for (const [pageNum, el] of pageElMapRef.current) {
        const rect = el.getBoundingClientRect();
        const center = rect.top + rect.height * 0.35;
        const dist = Math.abs(center - (containerTop + container.clientHeight * 0.35));
        if (dist < bestDist) {
          bestDist = dist;
          bestPage = pageNum;
        }
      }
      onCurrentPageChange(bestPage);
    };

    container.addEventListener("scroll", handleScroll, { passive: true });
    return () => container.removeEventListener("scroll", handleScroll);
  }, [pages.length, onCurrentPageChange]);

  // Programmatic jump to page
  useEffect(() => {
    if (!scrollToPageSignal) return;
    const el = pageElMapRef.current.get(scrollToPageSignal.pageNumber);
    if (el) {
      scrollPageIntoContainer(el, "smooth");
    }
  }, [scrollToPageSignal, scrollPageIntoContainer]);

  // Delete selected annotation with Backspace / Delete, or Escape to exit placement tool
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.key === "Escape") {
        if (activeTool !== "select") {
          onSetActiveTool("select");
        }
        if (selectedAnnId) {
          onSelectAnn(null);
        }
        return;
      }
      if (!selectedAnnId) return;
      if (e.key === "Backspace" || e.key === "Delete") {
        const owner = pages.find((p) => p.annotations.some((a) => a.id === selectedAnnId));
        if (owner) {
          e.preventDefault();
          onDeleteAnnotation(owner.id, selectedAnnId);
          onSelectAnn(null);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedAnnId, pages, onDeleteAnnotation, onSelectAnn, activeTool, onSetActiveTool]);

  const computePageDisplayWidth = (page: PageRef) => {
    const eff = getEffectivePageSize(page);
    if (zoomMode === "fit-width") {
      return Math.max(360, Math.min(1180, containerWidth - 64));
    }
    // 100% scale = ~1.33 CSS px per PDF pt, scaled by customZoomScale
    return Math.max(260, Math.round(eff.widthPt * 1.333 * customZoomScale));
  };

  return (
    <div
      className="relative flex-1 min-h-0 min-w-0 flex flex-col bg-[#f6f1e8] overflow-hidden"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(EGAN_TAB_DRAG_MIME)) {
          e.preventDefault();
          setDragKind("tab");
        } else if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setDragKind("files");
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setDragKind(null);
        }
      }}
      onDrop={(e) => {
        setDragKind(null);
        const tabId = e.dataTransfer.getData(EGAN_TAB_DRAG_MIME);
        if (tabId) {
          e.preventDefault();
          onDroppedTab?.(tabId);
          return;
        }
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          e.preventDefault();
          onDroppedFiles(e.dataTransfer.files);
        }
      }}
    >
      {/* Floating Annotate / Markup Bar */}
      {pages.length > 0 && showAnnotateBar && (
        <div className="shrink-0 bg-[#fffaf3] border-b border-[#cfc4b3] px-2.5 py-1.5 space-y-1.5 select-none text-[#1c1915]">
          <div className="flex flex-wrap items-center justify-center gap-1">
            <button
              onClick={() => onSetActiveTool("select")}
              title="Select text / move markups / scroll (Esc)"
              className={`h-7 px-1.5 flex items-center gap-1 border text-[11px] font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
                activeTool === "select"
                  ? "bg-[#c4a265] text-[#0c1f33] border-[#a67c3d] font-semibold"
                  : "bg-[#f6f1e8] hover:bg-[#ede6d9] border-[#cfc4b3] text-[#1c1915]"
              }`}
            >
              <MousePointer2 className="w-3.5 h-3.5 shrink-0" />
              <span>Select</span>
            </button>

            <div className="h-7 flex items-center bg-[#f6f1e8] border border-[#cfc4b3] overflow-hidden divide-x divide-[#cfc4b3] shrink-0">
              {onCutSelected && (
                <button
                  type="button"
                  disabled={!canCutSelection}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={onCutSelected}
                  title={`Cut selected markup or text (${MOD_KEY_LABEL}X)`}
                  className="h-full px-1.5 flex items-center gap-1 text-[11px] font-medium leading-none whitespace-nowrap shrink-0 text-[#1c1915] hover:bg-[#ede6d9] disabled:opacity-45 disabled:pointer-events-none transition cursor-pointer"
                >
                  <Scissors className="w-3.5 h-3.5 shrink-0 text-[#0c1f33]" />
                  <span>Cut</span>
                </button>
              )}
              {onCopySelected && (
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={onCopySelected}
                  title={`Copy highlighted PDF text or selected markup (${MOD_KEY_LABEL}C)`}
                  className={`h-full px-1.5 flex items-center gap-1 text-[11px] font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
                    canCopySelection
                      ? "bg-[#0c1f33] text-[#fffaf3] hover:bg-[#16304a]"
                      : "text-[#1c1915] hover:bg-[#ede6d9]"
                  }`}
                >
                  <Copy className={`w-3.5 h-3.5 shrink-0 ${canCopySelection ? "text-[#c4a265]" : "text-[#0c1f33]"}`} />
                  <span>Copy</span>
                </button>
              )}
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={onPasteOntoPage}
                title={`Paste text, image, or copied markup onto current page (${MOD_KEY_LABEL}V)`}
                className="h-full px-1.5 flex items-center gap-1 text-[11px] font-medium leading-none whitespace-nowrap shrink-0 text-[#1c1915] hover:bg-[#ede6d9] transition cursor-pointer"
              >
                <ClipboardPaste className="w-3.5 h-3.5 shrink-0 text-[#0c1f33]" />
                <span>Paste</span>
              </button>
            </div>

            {/* Draw & Highlight */}
            <div className="h-7 flex items-center bg-[#f6f1e8] border border-[#cfc4b3] overflow-hidden divide-x divide-[#cfc4b3] shrink-0">
              {[
                { id: "highlight", label: "Highlight", icon: Highlighter },
                { id: "line", label: "Line", icon: Minus },
                { id: "rectangle", label: "Rect", icon: Square },
                { id: "circle", label: "Circle", icon: Circle },
              ].map((item) => {
                const Icon = item.icon;
                const active = activeTool === item.id;
                return (
                  <button
                    key={item.id}
                    title={active ? "Click again or press Esc to turn off" : item.label}
                    onClick={() => onSetActiveTool(active ? "select" : (item.id as ActiveTool))}
                    className={`h-full px-1.5 flex items-center gap-1 text-[11px] font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
                      active
                        ? "bg-[#c4a265] text-[#0c1f33] font-semibold"
                        : "text-[#1c1915] hover:bg-[#ede6d9]"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Text & Sign */}
            <div className="h-7 flex items-center bg-[#f6f1e8] border border-[#cfc4b3] overflow-hidden divide-x divide-[#cfc4b3] shrink-0">
              <button
                title={activeTool === "text" ? "Click again or press Esc to turn off" : "Insert Text Box"}
                onClick={() => onSetActiveTool(activeTool === "text" ? "select" : "text")}
                className={`h-full px-1.5 flex items-center gap-1 text-[11px] font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
                  activeTool === "text"
                    ? "bg-[#c4a265] text-[#0c1f33] font-semibold"
                    : "text-[#1c1915] hover:bg-[#ede6d9]"
                }`}
              >
                <Type className="w-3.5 h-3.5 shrink-0" />
                <span>Text</span>
              </button>

              <button
                title={activeTool === "date" ? "Click again or press Esc to turn off" : "Insert Today's Date"}
                onClick={() => onSetActiveTool(activeTool === "date" ? "select" : "date")}
                className={`h-full px-1.5 flex items-center gap-1 text-[11px] font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
                  activeTool === "date"
                    ? "bg-[#c4a265] text-[#0c1f33] font-semibold"
                    : "text-[#1c1915] hover:bg-[#ede6d9]"
                }`}
              >
                <Calendar className="w-3.5 h-3.5 shrink-0" />
                <span>Date</span>
              </button>

              <button
                title={
                  activeTool === "stamp"
                    ? "Click again or press Esc to turn off"
                    : activeStamp
                      ? `Place Signature or Stamp: ${activeStamp.label}`
                      : "Place Signature or Stamp"
                }
                onClick={() => {
                  if (activeTool === "stamp") {
                    onSetActiveTool("select");
                    return;
                  }
                  if (!activeStamp) {
                    onOpenStampModal();
                  }
                  onSetActiveTool("stamp");
                }}
                className={`h-full px-1.5 flex items-center gap-1 text-[11px] font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
                  activeTool === "stamp"
                    ? "bg-[#c4a265] text-[#0c1f33] font-semibold"
                    : "text-[#1c1915] hover:bg-[#ede6d9]"
                }`}
              >
                <PenTool className="w-3.5 h-3.5 shrink-0" />
                <span>Sign</span>
              </button>

              <button
                onClick={onOpenStampModal}
                title="Manage Signatures & Stamps"
                aria-label="Manage Signatures & Stamps"
                className="h-full px-1.5 flex items-center justify-center text-[#6b6459] hover:text-[#1c1915] hover:bg-[#ede6d9] transition cursor-pointer shrink-0"
              >
                <Stamp className="w-3.5 h-3.5 text-[#a67c3d] shrink-0" />
              </button>
            </div>

            {/* Cover & Redact */}
            <div className="h-7 flex items-center bg-[#f6f1e8] border border-[#cfc4b3] overflow-hidden divide-x divide-[#cfc4b3] shrink-0">
              <button
                title={activeTool === "whiteout" ? "Click again or press Esc to turn off" : "Whiteout Box"}
                onClick={() => onSetActiveTool(activeTool === "whiteout" ? "select" : "whiteout")}
                className={`h-full px-1.5 flex items-center gap-1 text-[11px] font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
                  activeTool === "whiteout"
                    ? "bg-[#c4a265] text-[#0c1f33] font-semibold"
                    : "text-[#1c1915] hover:bg-[#ede6d9]"
                }`}
              >
                <Eraser className="w-3.5 h-3.5 shrink-0" />
                <span>Whiteout</span>
              </button>

              <button
                title={
                  activeTool === "redact"
                    ? "Click again or press Esc to turn off"
                    : "True Redact — permanently strips content underneath"
                }
                onClick={() => onSetActiveTool(activeTool === "redact" ? "select" : "redact")}
                className={`h-full px-1.5 flex items-center gap-1 text-[11px] font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
                  activeTool === "redact"
                    ? "bg-[#8f3d32] text-[#fffaf3] font-semibold"
                    : "text-[#8f3d32] hover:bg-[#8f3d32]/10"
                }`}
              >
                <EyeOff className="w-3.5 h-3.5 shrink-0" />
                <span>Redact</span>
              </button>
            </div>

            <label
              title="Permanently locks form fields, signatures, and edits into the PDF when saving so nothing can be moved or changed later"
              className="h-7 px-1.5 flex items-center gap-1 bg-[#f6f1e8] border border-[#cfc4b3] text-[11px] font-medium leading-none text-[#1c1915] hover:bg-[#ede6d9] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <input
                type="checkbox"
                checked={flattenOnSave}
                onChange={onToggleFlattenOnSave}
                className="border-[#cfc4b3] bg-[#fffaf3] accent-[#2f5d50]"
              />
              <ShieldCheck className="w-3.5 h-3.5 text-[#2f5d50] shrink-0" />
              <span>Lock</span>
            </label>
          </div>

          {/* Contextual Highlight / Shape Controls */}
          {(activeTool === "highlight" || selectedAnnInfo?.ann.kind === "highlight") && (
            <div className="flex items-center justify-center gap-2 pt-1.5 border-t border-[#d9d0c2] text-xs text-[#1c1915]">
              <span className="text-[#6b6459]">Highlight Color:</span>
              {HIGHLIGHT_SWATCHES.map((s) => {
                const current =
                  selectedAnnInfo?.ann.kind === "highlight"
                    ? selectedAnnInfo.ann.color || "#fde047"
                    : highlightColor;
                return (
                  <button
                    key={s.color}
                    title={s.label}
                    onClick={() => {
                      setHighlightColor(s.color);
                      if (selectedAnnInfo?.ann.kind === "highlight") {
                        onUpdateAnnotation(selectedAnnInfo.pageId, selectedAnnInfo.ann.id, {
                          color: s.color,
                        });
                      }
                    }}
                    style={{ backgroundColor: s.color }}
                    className={`w-5 h-5 rounded-full border-2 cursor-pointer transition ${
                      current === s.color ? "border-[#0c1f33] scale-110" : "border-[#cfc4b3]"
                    }`}
                  />
                );
              })}
              <span className="text-[#6b6459] ml-2">Drag across text or area</span>
            </div>
          )}

          {(activeTool === "line" ||
            activeTool === "rectangle" ||
            activeTool === "circle" ||
            selectedAnnInfo?.ann.kind === "line" ||
            selectedAnnInfo?.ann.kind === "rectangle" ||
            selectedAnnInfo?.ann.kind === "circle") && (
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1.5 border-t border-[#d9d0c2] text-xs text-[#1c1915]">
              <div className="flex items-center gap-1.5">
                <span className="text-[#6b6459]">Color:</span>
                {SHAPE_SWATCHES.map((s) => {
                  const selShape =
                    selectedAnnInfo &&
                    (selectedAnnInfo.ann.kind === "line" ||
                      selectedAnnInfo.ann.kind === "rectangle" ||
                      selectedAnnInfo.ann.kind === "circle")
                      ? selectedAnnInfo.ann
                      : null;
                  const current = selShape ? selShape.color || "#dc2626" : shapeColor;
                  return (
                    <button
                      key={s.color}
                      title={s.label}
                      onClick={() => {
                        setShapeColor(s.color);
                        if (selShape && selectedAnnInfo) {
                          onUpdateAnnotation(selectedAnnInfo.pageId, selShape.id, {
                            color: s.color,
                            fillColor: s.color,
                          });
                        }
                      }}
                      style={{ backgroundColor: s.color }}
                      className={`w-5 h-5 rounded-full border-2 cursor-pointer transition ${
                        current === s.color ? "border-[#0c1f33] scale-110" : "border-[#cfc4b3]"
                      }`}
                    />
                  );
                })}
              </div>

              {(activeTool === "rectangle" ||
                activeTool === "circle" ||
                selectedAnnInfo?.ann.kind === "rectangle" ||
                selectedAnnInfo?.ann.kind === "circle") && (
                <div className="h-7 flex items-center bg-[#f6f1e8] border border-[#cfc4b3] overflow-hidden divide-x divide-[#cfc4b3]">
                  {(() => {
                    const selBox =
                      selectedAnnInfo &&
                      (selectedAnnInfo.ann.kind === "rectangle" ||
                        selectedAnnInfo.ann.kind === "circle")
                        ? selectedAnnInfo.ann
                        : null;
                    const isFilled = selBox ? Boolean(selBox.filled) : shapeFilled;
                    return (
                      <>
                        <button
                          onClick={() => {
                            setShapeFilled(false);
                            if (selBox && selectedAnnInfo) {
                              onUpdateAnnotation(selectedAnnInfo.pageId, selBox.id, {
                                filled: false,
                              });
                            }
                          }}
                          className={`h-full px-2.5 text-xs font-medium leading-none cursor-pointer transition ${
                            !isFilled ? "bg-[#0c1f33] text-[#fffaf3]" : "text-[#6b6459] hover:bg-[#ede6d9] hover:text-[#1c1915]"
                          }`}
                        >
                          Outline
                        </button>
                        <button
                          onClick={() => {
                            setShapeFilled(true);
                            if (selBox && selectedAnnInfo) {
                              onUpdateAnnotation(selectedAnnInfo.pageId, selBox.id, {
                                filled: true,
                                fillColor: selBox.color || shapeColor,
                                opacity: 0.22,
                              });
                            }
                          }}
                          className={`h-full px-2.5 text-xs font-medium leading-none cursor-pointer transition ${
                            isFilled ? "bg-[#0c1f33] text-[#fffaf3]" : "text-[#6b6459] hover:bg-[#ede6d9] hover:text-[#1c1915]"
                          }`}
                        >
                          Shaded Fill
                        </button>
                      </>
                    );
                  })()}
                </div>
              )}

              <div className="h-7 flex items-center bg-[#f6f1e8] border border-[#cfc4b3] overflow-hidden divide-x divide-[#cfc4b3]">
                {STROKE_OPTIONS.map((opt) => {
                  const selShape =
                    selectedAnnInfo &&
                    (selectedAnnInfo.ann.kind === "line" ||
                      selectedAnnInfo.ann.kind === "rectangle" ||
                      selectedAnnInfo.ann.kind === "circle")
                      ? selectedAnnInfo.ann
                      : null;
                  const currentW = selShape
                    ? selShape.strokeWidth ?? 2.5
                    : shapeStrokeWidth;
                  return (
                    <button
                      key={opt.label}
                      onClick={() => {
                        setShapeStrokeWidth(opt.value);
                        if (selShape && selectedAnnInfo) {
                          onUpdateAnnotation(selectedAnnInfo.pageId, selShape.id, {
                            strokeWidth: opt.value,
                          });
                        }
                      }}
                      className={`h-full px-2.5 text-xs font-medium leading-none cursor-pointer transition ${
                        currentW === opt.value
                          ? "bg-[#0c1f33] text-[#fffaf3]"
                          : "text-[#6b6459] hover:bg-[#ede6d9] hover:text-[#1c1915]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <span className="text-[#6b6459]">Hold Shift for straight / square</span>
            </div>
          )}
        </div>
      )}

      {/* Main Scroll Viewport — ALWAYS Single-Page Continuous Vertical Scroll */}
      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-y-auto overflow-x-auto px-4 py-6 space-y-5"
      >
        {pages.length === 0 ? (
          <div className="min-h-full flex flex-col items-center justify-center gap-4 py-4">
            <div className="max-w-lg w-full border-2 border-dashed border-[#cfc4b3] bg-[#fffaf3] p-10 text-center space-y-5 shadow-[0_12px_32px_-16px_rgba(12,31,51,0.18)]">
              <div className="w-14 h-14 bg-[#0c1f33] border border-[#c4a265] flex items-center justify-center mx-auto">
                <FilePlus2 className="w-7 h-7 text-[#c4a265]" />
              </div>
              <div className="space-y-1.5">
                <h1 className="font-egan-display text-2xl font-bold text-[#0c1f33]">
                  Drop anything here
                </h1>
                <p className="text-xs text-[#6b6459] leading-relaxed">
                  PDFs, Word docs (.docx, .doc), iPhone photos (.heic), JPG, PNG, and scans &mdash; always opens in locked <span className="text-[#1c1915] font-semibold">single-page continuous scroll</span> with zero ads or accounts.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                <button
                  onClick={onOpenFile}
                  className="px-4 py-2.5 bg-[#0c1f33] hover:bg-[#16304a] border border-[#c4a265] text-[#fffaf3] text-xs font-semibold flex items-center gap-2 cursor-pointer"
                >
                  <FolderOpen className="w-4 h-4 text-[#c4a265]" />
                  <span>Open File…</span>
                </button>
                <button
                  onClick={onOpenEncompass}
                  className="px-4 py-2.5 bg-[#ede6d9] hover:bg-[#dfd6c7] border border-[#cfc4b3] text-[#1c1915] text-xs font-semibold flex items-center gap-2 cursor-pointer"
                >
                  <Building2 className="w-4 h-4 text-[#2f5d50]" />
                  <span>Browse Encompass eFolder</span>
                </button>
              </div>
            </div>

            {recentFiles.length > 0 && (
              <div className="max-w-lg w-full border border-[#cfc4b3] bg-[#fffaf3] overflow-hidden shadow-md">
                <RecentFilesList
                  entries={recentFiles}
                  onSelect={onOpenRecent}
                  onClear={onClearRecents}
                  maxHeightClass="max-h-56"
                />
              </div>
            )}
          </div>
        ) : (
          pages.map((page, index) => (
            <PageCanvasView
              key={page.id}
              page={page}
              pageNumber={index + 1}
              sources={sources}
              displayWidthPx={computePageDisplayWidth(page)}
              activeTool={activeTool}
              activeStamp={activeStamp}
              highlightColor={highlightColor}
              shapeColor={shapeColor}
              shapeFilled={shapeFilled}
              shapeStrokeWidth={shapeStrokeWidth}
              selectedAnnId={selectedAnnId}
              onSelectAnn={onSelectAnn}
              onAddAnnotation={onAddAnnotation}
              onUpdateAnnotation={onUpdateAnnotation}
              onDeleteAnnotation={onDeleteAnnotation}
              onCopyAnnotation={onCopyAnnotation}
              onOpenStampModal={onOpenStampModal}
              disableLinks={disableLinks}
              onActivateLink={handleActivatePageLink}
              registerPageEl={registerPageEl}
            />
          ))
        )}
      </div>

      {/* Floating Magnifying-Glass Zoom Controls */}
      {pages.length > 0 && onZoomIn && onZoomOut && onFitWidth && (
        <div className="absolute bottom-4 right-5 z-20 h-9 flex items-center bg-[#0c1f33] border-2 border-[#c4a265] shadow-xl text-[#fffaf3] divide-x divide-[#c4a265]/35 select-none">
          <button
            type="button"
            onClick={onZoomOut}
            title="Zoom Out (⌘− or Pinch)"
            aria-label="Zoom Out"
            className="h-full px-2.5 flex items-center justify-center hover:bg-[#16304a] text-[#c4a265] hover:text-[#fffaf3] cursor-pointer transition"
          >
            <ZoomOut className="w-4 h-4 shrink-0" />
          </button>
          <button
            type="button"
            onClick={onFitWidth}
            title="Reset to Fit Width (⌘9)"
            className="h-full px-2.5 text-xs font-semibold tracking-wide hover:bg-[#16304a] text-[#fffaf3] whitespace-nowrap cursor-pointer transition"
          >
            {zoomMode === "fit-width"
              ? `Fit · ${Math.round(effectiveScale * 100)}%`
              : `${Math.round(effectiveScale * 100)}%`}
          </button>
          <button
            type="button"
            onClick={onZoomIn}
            title="Zoom In (⌘+ or Pinch)"
            aria-label="Zoom In"
            className="h-full px-2.5 flex items-center justify-center hover:bg-[#16304a] text-[#c4a265] hover:text-[#fffaf3] cursor-pointer transition"
          >
            <ZoomIn className="w-4 h-4 shrink-0" />
          </button>
        </div>
      )}

      {/* Drag-over Visual Overlay */}
      {dragKind && (
        <div className="absolute inset-0 z-40 bg-[#0c1f33]/75 backdrop-blur-xs border-4 border-dashed border-[#c4a265] flex items-center justify-center pointer-events-none">
          <div className="bg-[#fffaf3] border border-[#c4a265] px-6 py-4 text-center shadow-2xl">
            <p className="font-egan-display text-sm font-semibold text-[#0c1f33]">
              {dragKind === "tab"
                ? "Drop tab here to combine, insert, or replace pages"
                : "Drop PDF, Word doc, or photo to open or add pages"}
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
