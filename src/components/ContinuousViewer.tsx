import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Building2,
  Calendar,
  Circle,
  Eraser,
  EyeOff,
  FilePlus2,
  FolderOpen,
  Highlighter,
  Minus,
  MousePointer2,
  PenTool,
  ShieldCheck,
  Square,
  Stamp,
  Trash2,
  Type,
} from "lucide-react";
import type { RecentFileEntry, SavedStamp } from "../../electron/types";
import { EGAN_TAB_DRAG_MIME } from "../lib/tabManager";
import type { ActiveTool, PageAnnotation, PageRef, SourceAsset } from "../types/pdf";
import { getEffectivePageSize, nextId } from "../lib/pdfEngine";
import { renderBasePageToCanvas } from "../lib/pdfRender";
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
  onOpenStampModal: () => void;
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
  onOpenStampModal,
  registerPageEl,
}) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const editingInputRef = useRef<HTMLInputElement>(null);
  const didDragMoveRef = useRef(false);
  const wasSelectedOnDownRef = useRef(false);
  const [isVisible, setIsVisible] = useState(pageNumber <= 2);
  const [renderError, setRenderError] = useState<string | null>(null);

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

  const renderKey = `${page.sourceId}-${page.sourcePageIndex}-${page.baseRotation}-${page.rotationDelta}-${page.enhancedImageBytes?.byteLength ?? 0}-${Math.round(displayWidthPx)}`;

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
        await renderBasePageToCanvas(sources, page, canvas, Math.round(displayWidthPx * dpr), {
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
  }, [isVisible, renderKey, sources, page, displayWidthPx]);

  const toNorm = (clientX: number, clientY: number) => {
    const rect = wrapperRef.current!.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
    };
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;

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
      className={`relative mx-auto bg-white shadow-2xl shadow-black/60 rounded-sm overflow-hidden shrink-0 ${
        isDrawTool ? "cursor-crosshair" : ""
      }`}
    >
      <canvas ref={canvasRef} className="w-full h-full block pointer-events-none" />

      {/* SVG Layer for Lines */}
      {(lineAnnotations.length > 0 || (drawBox && activeTool === "line")) && (
        <svg
          width={displayWidthPx}
          height={displayHeightPx}
          viewBox={`0 0 ${displayWidthPx} ${displayHeightPx}`}
          className="absolute inset-0 pointer-events-none"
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
                    stroke="#38bdf8"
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

      {/* Delete button for selected line */}
      {lineAnnotations
        .filter((a) => a.id === selectedAnnId)
        .map((ann) => {
          const midX = ((ann.x + (ann.x2 ?? ann.x)) / 2) * 100;
          const midY = ((ann.y + (ann.y2 ?? ann.y)) / 2) * 100;
          return (
            <button
              key={`del-${ann.id}`}
              style={{ left: `${midX}%`, top: `${midY}%` }}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onDeleteAnnotation(page.id, ann.id);
              }}
              className="absolute -translate-x-1/2 -translate-y-1/2 z-20 w-5 h-5 rounded-full bg-rose-600 text-white flex items-center justify-center shadow cursor-pointer"
              title="Remove line"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          );
        })}

      {renderError && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-100 p-6 text-center">
          <div className="max-w-sm space-y-1 text-slate-700">
            <p className="text-xs font-semibold text-rose-700">
              Could not render Page {pageNumber}
            </p>
            <p className="text-[11px] text-slate-500 break-words">{renderError}</p>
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
            className={`absolute group ${isEditing ? "cursor-text" : "cursor-move"} ${
              isSel ? "ring-2 ring-sky-500 ring-offset-1" : ""
            }`}
          >
            {ann.kind === "whiteout" && (
              <div className="w-full h-full bg-white border border-slate-300/60" />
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
                  className="w-full h-full bg-white/95 text-slate-950 placeholder:text-slate-400 px-1.5 border border-sky-500 rounded-xs outline-none select-text cursor-text shadow-sm"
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
                    onDeleteAnnotation(page.id, ann.id);
                  }}
                  className="absolute -top-3 -right-3 w-5 h-5 rounded-full bg-rose-600 text-white flex items-center justify-center shadow cursor-pointer"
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
                    className="absolute -bottom-1.5 -right-1.5 w-3.5 h-3.5 rounded-sm bg-sky-500 border border-white shadow cursor-nwse-resize"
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
                  ? "bg-black/75 border-rose-500"
                  : "bg-white/90 border-sky-500"
              }`}
            />
          );
        })()}

      {/* Subtle page badge */}
      <div className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-slate-900/75 text-[10px] font-medium text-slate-200 pointer-events-none">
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
  onOpenFile: () => void;
  onOpenEncompass: () => void;
  recentFiles: RecentFileEntry[];
  onOpenRecent: (filePath: string) => void;
  onClearRecents: () => void;
  onDroppedFiles: (files: FileList) => void;
  onDroppedTab?: (tabId: string) => void;
  scrollToPageSignal: { pageNumber: number; seq: number } | null;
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
  onOpenFile,
  onOpenEncompass,
  recentFiles,
  onOpenRecent,
  onClearRecents,
  onDroppedFiles,
  onDroppedTab,
  scrollToPageSignal,
}) => {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const pageElMapRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const [containerWidth, setContainerWidth] = useState(900);
  const [selectedAnnId, setSelectedAnnId] = useState<string | null>(null);
  const [dragKind, setDragKind] = useState<"files" | "tab" | null>(null);
  const [highlightColor, setHighlightColor] = useState("#fde047");
  const [shapeColor, setShapeColor] = useState("#dc2626");
  const [shapeFilled, setShapeFilled] = useState(false);
  const [shapeStrokeWidth, setShapeStrokeWidth] = useState(2.5);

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
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [scrollToPageSignal]);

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
          setSelectedAnnId(null);
        }
        return;
      }
      if (!selectedAnnId) return;
      if (e.key === "Backspace" || e.key === "Delete") {
        const owner = pages.find((p) => p.annotations.some((a) => a.id === selectedAnnId));
        if (owner) {
          e.preventDefault();
          onDeleteAnnotation(owner.id, selectedAnnId);
          setSelectedAnnId(null);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedAnnId, pages, onDeleteAnnotation, activeTool, onSetActiveTool]);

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
      className="relative flex-1 flex flex-col bg-slate-950 overflow-hidden"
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
        <div className="shrink-0 bg-slate-900/90 border-b border-slate-800 px-3 py-1.5 space-y-1.5 select-none">
          <div className="flex items-center justify-center gap-2 overflow-x-auto no-scrollbar">
            <button
              onClick={() => onSetActiveTool("select")}
              title="Select / Move / Scroll (Esc)"
              className={`h-8 px-2.5 flex items-center gap-1.5 rounded-md border text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
                activeTool === "select"
                  ? "bg-sky-600/25 text-sky-300 border-sky-500/40"
                  : "bg-slate-800/90 hover:bg-slate-700/90 border-slate-700/70 text-slate-200"
              }`}
            >
              <MousePointer2 className="w-3.5 h-3.5 shrink-0" />
              <span>Select</span>
            </button>

            {/* Draw & Highlight */}
            <div className="h-8 flex items-center rounded-md bg-slate-800/90 border border-slate-700/70 overflow-hidden divide-x divide-slate-700/70 shrink-0">
              {[
                { id: "highlight", label: "Highlight", icon: Highlighter },
                { id: "line", label: "Line", icon: Minus },
                { id: "rectangle", label: "Rectangle", icon: Square },
                { id: "circle", label: "Circle", icon: Circle },
              ].map((item) => {
                const Icon = item.icon;
                const active = activeTool === item.id;
                return (
                  <button
                    key={item.id}
                    title={active ? "Click again or press Esc to turn off" : item.label}
                    onClick={() => onSetActiveTool(active ? "select" : (item.id as ActiveTool))}
                    className={`h-full px-2.5 flex items-center gap-1.5 text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
                      active
                        ? item.id === "highlight"
                          ? "bg-amber-500 text-slate-950"
                          : "bg-sky-600 text-white"
                        : "text-slate-200 hover:bg-slate-700/90"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Text & Sign */}
            <div className="h-8 flex items-center rounded-md bg-slate-800/90 border border-slate-700/70 overflow-hidden divide-x divide-slate-700/70 shrink-0">
              <button
                title={activeTool === "text" ? "Click again or press Esc to turn off" : "Insert Text Box"}
                onClick={() => onSetActiveTool(activeTool === "text" ? "select" : "text")}
                className={`h-full px-2.5 flex items-center gap-1.5 text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
                  activeTool === "text"
                    ? "bg-sky-600 text-white"
                    : "text-slate-200 hover:bg-slate-700/90"
                }`}
              >
                <Type className="w-3.5 h-3.5 shrink-0" />
                <span>Text</span>
              </button>

              <button
                title={activeTool === "date" ? "Click again or press Esc to turn off" : "Insert Today's Date"}
                onClick={() => onSetActiveTool(activeTool === "date" ? "select" : "date")}
                className={`h-full px-2.5 flex items-center gap-1.5 text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
                  activeTool === "date"
                    ? "bg-sky-600 text-white"
                    : "text-slate-200 hover:bg-slate-700/90"
                }`}
              >
                <Calendar className="w-3.5 h-3.5 shrink-0" />
                <span>Date</span>
              </button>

              <button
                title={activeTool === "stamp" ? "Click again or press Esc to turn off" : "Place Signature or Stamp"}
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
                className={`h-full px-2.5 flex items-center gap-1.5 text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
                  activeTool === "stamp"
                    ? "bg-sky-600 text-white"
                    : "text-slate-200 hover:bg-slate-700/90"
                }`}
              >
                <PenTool className="w-3.5 h-3.5 shrink-0" />
                <span className="max-w-28 truncate">
                  {activeStamp ? `Sign (${activeStamp.label})` : "Sign"}
                </span>
              </button>

              <button
                onClick={onOpenStampModal}
                title="Manage Signatures & Stamps"
                className="h-full px-2.5 flex items-center gap-1.5 text-xs font-medium leading-none whitespace-nowrap shrink-0 text-slate-300 hover:text-white hover:bg-slate-700/90 transition cursor-pointer"
              >
                <Stamp className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>Stamps</span>
              </button>
            </div>

            {/* Cover & Redact */}
            <div className="h-8 flex items-center rounded-md bg-slate-800/90 border border-slate-700/70 overflow-hidden divide-x divide-slate-700/70 shrink-0">
              <button
                title={activeTool === "whiteout" ? "Click again or press Esc to turn off" : "Whiteout Box"}
                onClick={() => onSetActiveTool(activeTool === "whiteout" ? "select" : "whiteout")}
                className={`h-full px-2.5 flex items-center gap-1.5 text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
                  activeTool === "whiteout"
                    ? "bg-sky-600 text-white"
                    : "text-slate-200 hover:bg-slate-700/90"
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
                className={`h-full px-2.5 flex items-center gap-1.5 text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
                  activeTool === "redact"
                    ? "bg-rose-600 text-white"
                    : "text-slate-200 hover:bg-slate-700/90"
                }`}
              >
                <EyeOff className="w-3.5 h-3.5 shrink-0" />
                <span>Redact</span>
              </button>
            </div>

            <label
              title="Permanently locks form fields, signatures, and edits into the PDF when saving so nothing can be moved or changed later"
              className="h-8 px-2.5 flex items-center gap-1.5 rounded-md bg-slate-800/70 border border-slate-700/60 text-xs font-medium leading-none text-slate-300 hover:text-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <input
                type="checkbox"
                checked={flattenOnSave}
                onChange={onToggleFlattenOnSave}
                className="rounded border-slate-600 bg-slate-800 text-sky-500"
              />
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>Lock Edits</span>
            </label>
          </div>

          {/* Contextual Highlight / Shape Controls */}
          {(activeTool === "highlight" || selectedAnnInfo?.ann.kind === "highlight") && (
            <div className="flex items-center justify-center gap-2 pt-1.5 border-t border-slate-800/80 text-xs text-slate-300">
              <span className="text-slate-400">Highlight Color:</span>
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
                      current === s.color ? "border-white scale-110" : "border-slate-700"
                    }`}
                  />
                );
              })}
              <span className="text-slate-500 ml-2">Drag across text or area</span>
            </div>
          )}

          {(activeTool === "line" ||
            activeTool === "rectangle" ||
            activeTool === "circle" ||
            selectedAnnInfo?.ann.kind === "line" ||
            selectedAnnInfo?.ann.kind === "rectangle" ||
            selectedAnnInfo?.ann.kind === "circle") && (
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1.5 border-t border-slate-800/80 text-xs text-slate-300">
              <div className="flex items-center gap-1.5">
                <span className="text-slate-400">Color:</span>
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
                        current === s.color ? "border-white scale-110" : "border-slate-700"
                      }`}
                    />
                  );
                })}
              </div>

              {(activeTool === "rectangle" ||
                activeTool === "circle" ||
                selectedAnnInfo?.ann.kind === "rectangle" ||
                selectedAnnInfo?.ann.kind === "circle") && (
                <div className="h-7 flex items-center rounded-md bg-slate-800/90 border border-slate-700/70 overflow-hidden divide-x divide-slate-700/70">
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
                            !isFilled ? "bg-sky-600 text-white" : "text-slate-300 hover:bg-slate-700/90 hover:text-white"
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
                            isFilled ? "bg-sky-600 text-white" : "text-slate-300 hover:bg-slate-700/90 hover:text-white"
                          }`}
                        >
                          Shaded Fill
                        </button>
                      </>
                    );
                  })()}
                </div>
              )}

              <div className="h-7 flex items-center rounded-md bg-slate-800/90 border border-slate-700/70 overflow-hidden divide-x divide-slate-700/70">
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
                          ? "bg-sky-600 text-white"
                          : "text-slate-300 hover:bg-slate-700/90 hover:text-white"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <span className="text-slate-500">Hold Shift for straight / square</span>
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
            <div className="max-w-lg w-full rounded-3xl border-2 border-dashed border-slate-800 bg-slate-900/40 p-10 text-center space-y-5">
              <div className="w-14 h-14 rounded-2xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center mx-auto">
                <FilePlus2 className="w-7 h-7 text-sky-400" />
              </div>
              <div className="space-y-1.5">
                <h1 className="text-xl font-semibold text-slate-100">
                  Drop anything here
                </h1>
                <p className="text-xs text-slate-400 leading-relaxed">
                  PDFs, Word docs (.docx, .doc), iPhone photos (.heic), JPG, PNG, and scans — always opens in locked <span className="text-slate-200 font-medium">single-page continuous scroll</span> with zero ads or accounts.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                <button
                  onClick={onOpenFile}
                  className="px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold flex items-center gap-2 shadow-lg shadow-sky-900/30 cursor-pointer"
                >
                  <FolderOpen className="w-4 h-4" />
                  <span>Open File…</span>
                </button>
                <button
                  onClick={onOpenEncompass}
                  className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-semibold flex items-center gap-2 cursor-pointer"
                >
                  <Building2 className="w-4 h-4 text-emerald-400" />
                  <span>Browse Encompass eFolder</span>
                </button>
              </div>
            </div>

            {recentFiles.length > 0 && (
              <div className="max-w-lg w-full rounded-2xl border border-slate-800 bg-slate-900/60 overflow-hidden shadow-lg shadow-black/25">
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
              onSelectAnn={setSelectedAnnId}
              onAddAnnotation={onAddAnnotation}
              onUpdateAnnotation={onUpdateAnnotation}
              onDeleteAnnotation={onDeleteAnnotation}
              onOpenStampModal={onOpenStampModal}
              registerPageEl={registerPageEl}
            />
          ))
        )}
      </div>

      {/* Drag-over Visual Overlay */}
      {dragKind && (
        <div className="absolute inset-0 z-40 bg-sky-950/75 backdrop-blur-xs border-4 border-dashed border-sky-400 flex items-center justify-center pointer-events-none">
          <div className="bg-slate-900 border border-sky-500/50 rounded-2xl px-6 py-4 text-center shadow-2xl">
            <p className="text-sm font-semibold text-sky-300">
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
