import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Building2,
  Calendar,
  Eraser,
  EyeOff,
  FilePlus2,
  FolderOpen,
  PenTool,
  ShieldCheck,
  Stamp,
  Trash2,
  Type,
} from "lucide-react";
import type { SavedStamp } from "../../electron/types";
import { EGAN_TAB_DRAG_MIME } from "../lib/tabManager";
import type { ActiveTool, PageAnnotation, PageRef, SourceAsset } from "../types/pdf";
import { getEffectivePageSize, nextId } from "../lib/pdfEngine";
import { renderBasePageToCanvas } from "../lib/pdfRender";

interface PageCanvasProps {
  page: PageRef;
  pageNumber: number;
  sources: Map<string, SourceAsset>;
  displayWidthPx: number;
  activeTool: ActiveTool;
  activeStamp: SavedStamp | null;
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
  const [isVisible, setIsVisible] = useState(pageNumber <= 2);
  const [renderError, setRenderError] = useState<string | null>(null);

  const [drawBox, setDrawBox] = useState<{
    startX: number;
    startY: number;
    currX: number;
    currY: number;
  } | null>(null);

  const [dragMove, setDragMove] = useState<{
    annId: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const [editingAnnId, setEditingAnnId] = useState<string | null>(null);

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

    if (activeTool === "whiteout" || activeTool === "redact") {
      setDrawBox({ startX: pt.x, startY: pt.y, currX: pt.x, currY: pt.y });
      return;
    }

    if (activeTool === "text") {
      const id = nextId("ann");
      onAddAnnotation(page.id, {
        id,
        kind: "text",
        x: Math.min(pt.x, 0.8),
        y: Math.min(pt.y, 0.94),
        width: 0.24,
        height: 0.04,
        text: "Click to edit",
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
      setDrawBox((prev) => (prev ? { ...prev, currX: pt.x, currY: pt.y } : null));
    } else if (dragMove) {
      const rect = wrapperRef.current!.getBoundingClientRect();
      const dx = (e.clientX - dragMove.startClientX) / rect.width;
      const dy = (e.clientY - dragMove.startClientY) / rect.height;
      onUpdateAnnotation(page.id, dragMove.annId, {
        x: Math.max(0, Math.min(0.95, dragMove.origX + dx)),
        y: Math.max(0, Math.min(0.95, dragMove.origY + dy)),
      });
    }
  };

  const handleMouseUp = () => {
    if (drawBox) {
      const x = Math.min(drawBox.startX, drawBox.currX);
      const y = Math.min(drawBox.startY, drawBox.currY);
      const width = Math.abs(drawBox.currX - drawBox.startX);
      const height = Math.abs(drawBox.currY - drawBox.startY);
      setDrawBox(null);
      if (width > 0.015 && height > 0.01) {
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
    if (dragMove) {
      setDragMove(null);
    }
  };

  return (
    <div
      ref={wrapperRef}
      data-page-number={pageNumber}
      style={{ width: displayWidthPx, height: displayHeightPx }}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      className={`relative mx-auto bg-white shadow-2xl shadow-black/60 rounded-sm overflow-hidden shrink-0 ${
        activeTool === "whiteout" || activeTool === "redact" || activeTool === "text" || activeTool === "date" || activeTool === "stamp"
          ? "cursor-crosshair"
          : ""
      }`}
    >
      <canvas ref={canvasRef} className="w-full h-full block pointer-events-none" />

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

      {/* Interactive Annotations Overlay */}
      {page.annotations.map((ann) => {
        const isSel = ann.id === selectedAnnId;
        const isEditing = ann.id === editingAnnId;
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
              onSelectAnn(ann.id);
              setDragMove({
                annId: ann.id,
                startClientX: e.clientX,
                startClientY: e.clientY,
                origX: ann.x,
                origY: ann.y,
              });
            }}
            onDoubleClick={(e) => {
              if (ann.kind === "text" || ann.kind === "date") {
                e.stopPropagation();
                setEditingAnnId(ann.id);
              }
            }}
            className={`absolute group cursor-move ${
              isSel ? "ring-2 ring-sky-500 ring-offset-1" : ""
            }`}
          >
            {ann.kind === "whiteout" && (
              <div className="w-full h-full bg-white border border-slate-300/60" />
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
                  autoFocus
                  type="text"
                  value={ann.text ?? ""}
                  onChange={(e) => onUpdateAnnotation(page.id, ann.id, { text: e.target.value })}
                  onBlur={() => setEditingAnnId(null)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === "Escape") setEditingAnnId(null);
                  }}
                  style={{ fontSize: `${Math.max(10, ((ann.fontSize ?? 12) / 612) * displayWidthPx)}px` }}
                  className="w-full h-full bg-sky-50/90 text-slate-950 px-1 border border-sky-500 outline-none"
                />
              ) : (
                <div
                  style={{
                    fontSize: `${Math.max(10, ((ann.fontSize ?? 12) / 612) * displayWidthPx)}px`,
                    color: ann.color || "#0f172a",
                  }}
                  className="w-full h-full px-0.5 leading-tight whitespace-nowrap select-none"
                >
                  {ann.text}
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
            )}
          </div>
        );
      })}

      {/* Live drag rectangle preview for whiteout / redact */}
      {drawBox && (
        <div
          style={{
            left: `${Math.min(drawBox.startX, drawBox.currX) * 100}%`,
            top: `${Math.min(drawBox.startY, drawBox.currY) * 100}%`,
            width: `${Math.abs(drawBox.currX - drawBox.startX) * 100}%`,
            height: `${Math.abs(drawBox.currY - drawBox.startY) * 100}%`,
          }}
          className={`absolute pointer-events-none border-2 ${
            activeTool === "redact"
              ? "bg-black/75 border-rose-500"
              : "bg-white/90 border-sky-500"
          }`}
        />
      )}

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
  onDroppedFiles,
  onDroppedTab,
  scrollToPageSignal,
}) => {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const pageElMapRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const [containerWidth, setContainerWidth] = useState(900);
  const [selectedAnnId, setSelectedAnnId] = useState<string | null>(null);
  const [dragKind, setDragKind] = useState<"files" | "tab" | null>(null);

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
      {/* Floating Annotate / Sign Bar */}
      {pages.length > 0 && showAnnotateBar && (
        <div className="shrink-0 bg-slate-900/95 border-b border-slate-800 px-3 py-1.5 flex flex-wrap items-center justify-center gap-1.5 select-none">
          {[
            { id: "text", label: "Text", icon: Type },
            { id: "date", label: "Today's Date", icon: Calendar },
            { id: "stamp", label: activeStamp ? `Sign (${activeStamp.label})` : "Signature / Stamp", icon: PenTool },
            { id: "whiteout", label: "Whiteout", icon: Eraser },
            { id: "redact", label: "True Redact", icon: EyeOff },
          ].map((item) => {
            const Icon = item.icon;
            const active = activeTool === item.id;
            return (
              <button
                key={item.id}
                title={active ? "Click again or press Esc to turn off" : undefined}
                onClick={() => {
                  if (active) {
                    onSetActiveTool("select");
                    return;
                  }
                  if (item.id === "stamp" && !activeStamp) {
                    onOpenStampModal();
                  }
                  onSetActiveTool(item.id as ActiveTool);
                }}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition cursor-pointer ${
                  active
                    ? item.id === "redact"
                      ? "bg-rose-600 text-white"
                      : "bg-sky-600 text-white"
                    : "bg-slate-800 hover:bg-slate-700 text-slate-200"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}

          <button
            onClick={onOpenStampModal}
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs cursor-pointer"
          >
            <Stamp className="w-3.5 h-3.5 text-amber-400" />
            <span>Stamps…</span>
          </button>

          <div className="h-4 w-px bg-slate-700 mx-1" />

          <label
            title="Permanently locks form fields, signatures, and edits into the PDF when saving so nothing can be moved or changed later"
            className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer px-1.5"
          >
            <input
              type="checkbox"
              checked={flattenOnSave}
              onChange={onToggleFlattenOnSave}
              className="rounded border-slate-600 bg-slate-800 text-sky-500"
            />
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>Lock in All Changes</span>
          </label>
        </div>
      )}

      {/* Main Scroll Viewport — ALWAYS Single-Page Continuous Vertical Scroll */}
      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-y-auto overflow-x-auto px-4 py-6 space-y-5"
      >
        {pages.length === 0 ? (
          <div className="h-full flex items-center justify-center">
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
