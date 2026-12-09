import React, { useEffect, useRef, useState } from "react";
import {
  FileOutput,
  Plus,
  RefreshCw,
  RotateCw,
  Scissors,
  Trash2,
} from "lucide-react";
import type { PageRef, SourceAsset } from "../types/pdf";
import { getEffectivePageSize } from "../lib/pdfEngine";
import { paintAnnotationsOnCanvas, renderBasePageToCanvas } from "../lib/pdfRender";
import { EGAN_TAB_DRAG_MIME } from "../lib/tabManager";

interface ThumbnailItemProps {
  page: PageRef;
  index: number;
  sources: Map<string, SourceAsset>;
  isActive: boolean;
  isSelected: boolean;
  onSelect: (index: number, e: React.MouseEvent) => void;
  onReplacePage: (index: number) => void;
  onInsertAfter: (index: number) => void;
  onRotatePage: (pageId: string) => void;
  onDeletePage: (pageId: string) => void;
  onDragStart: (index: number) => void;
  onDragOver: (e: React.DragEvent, index: number) => void;
  onDrop: (e: React.DragEvent, index: number) => void;
  isDragOver: boolean;
  dragOverLabel?: string;
  onContextMenu: (e: React.MouseEvent, index: number) => void;
}

const ThumbnailItem: React.FC<ThumbnailItemProps> = ({
  page,
  index,
  sources,
  isActive,
  isSelected,
  onSelect,
  onReplacePage,
  onInsertAfter,
  onRotatePage,
  onDeletePage,
  onDragStart,
  onDragOver,
  onDrop,
  isDragOver,
  dragOverLabel,
  onContextMenu,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isVisible, setIsVisible] = useState(false);

  const effective = getEffectivePageSize(page);
  const renderKey = `${page.sourceId}-${page.sourcePageIndex}-${page.baseRotation}-${page.rotationDelta}-${page.enhancedImageBytes?.byteLength ?? 0}-${page.annotations.length}`;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setIsVisible(true);
        }
      },
      { rootMargin: "250px 0px" }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    if (!isVisible) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;

    (async () => {
      try {
        await renderBasePageToCanvas(sources, page, canvas, 220);
        if (cancelled) return;
        const ctx = canvas.getContext("2d");
        if (ctx && page.annotations.length > 0) {
          await paintAnnotationsOnCanvas(ctx, page.annotations, canvas.width, canvas.height);
        }
      } catch {
        // ignore stale render
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isVisible, renderKey, sources, page]);

  return (
    <div
      ref={containerRef}
      draggable
      onDragStart={() => onDragStart(index)}
      onDragOver={(e) => onDragOver(e, index)}
      onDrop={(e) => onDrop(e, index)}
      onClick={(e) => onSelect(index, e)}
      onContextMenu={(e) => onContextMenu(e, index)}
      className={`group relative rounded-xl p-2 transition cursor-pointer border ${
        isDragOver
          ? "border-sky-400 bg-sky-500/15"
          : isSelected
            ? "border-sky-500 bg-sky-500/15 ring-1 ring-sky-500/40"
            : isActive
              ? "border-slate-500 bg-slate-800/80"
              : "border-transparent hover:border-slate-700 hover:bg-slate-800/40"
      }`}
    >
      <div
        className="w-full bg-white rounded-md overflow-hidden shadow-md flex items-center justify-center"
        style={{ aspectRatio: `${effective.widthPt} / ${effective.heightPt}` }}
      >
        <canvas ref={canvasRef} className="w-full h-full object-contain block" />
      </div>

      {/* Hover quick-action strip */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="opacity-0 group-hover:opacity-100 transition-opacity absolute top-3 right-3 flex items-center gap-1 bg-slate-950/90 backdrop-blur border border-slate-700 rounded-lg p-1 shadow-lg"
      >
        <button
          onClick={() => onReplacePage(index)}
          title="Replace this page (PDF or scanned image)"
          className="p-1 rounded hover:bg-sky-600 text-slate-200 hover:text-white cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => onInsertAfter(index)}
          title="Insert PDF or image after this page"
          className="p-1 rounded hover:bg-slate-700 text-slate-200 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => onRotatePage(page.id)}
          title="Rotate 90° clockwise"
          className="p-1 rounded hover:bg-slate-700 text-slate-200 cursor-pointer"
        >
          <RotateCw className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => onDeletePage(page.id)}
          title="Delete page"
          className="p-1 rounded hover:bg-rose-600 text-slate-200 hover:text-white cursor-pointer"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="mt-1.5 flex items-center justify-between px-1">
        <span className="text-[11px] font-medium text-slate-300">Page {index + 1}</span>
        {isDragOver && dragOverLabel ? (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/25 text-sky-300 font-medium">
            {dragOverLabel}
          </span>
        ) : page.enhancedImageBytes ? (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">
            Cleaned
          </span>
        ) : null}
      </div>
    </div>
  );
};

interface ThumbnailRailProps {
  pages: PageRef[];
  sources: Map<string, SourceAsset>;
  currentPageIndex: number;
  selectedPageIds: Set<string>;
  cutAfterIndices: number[];
  onSelectPage: (index: number, e: React.MouseEvent) => void;
  onReplacePage: (index: number) => void;
  onInsertAfter: (index: number) => void;
  onRotatePages: (ids: Set<string>) => void;
  onDeletePages: (ids: Set<string>) => void;
  onReorderPages: (fromIndex: number, toIndex: number) => void;
  onDropTabAfterIndex?: (tabId: string, afterIndex: number) => void;
  onToggleCut: (afterIndex: number) => void;
  onSplitNow: () => void;
  onExtractSelected: () => void;
}

export const ThumbnailRail: React.FC<ThumbnailRailProps> = ({
  pages,
  sources,
  currentPageIndex,
  selectedPageIds,
  cutAfterIndices,
  onSelectPage,
  onReplacePage,
  onInsertAfter,
  onRotatePages,
  onDeletePages,
  onReorderPages,
  onDropTabAfterIndex,
  onToggleCut,
  onSplitNow,
  onExtractSelected,
}) => {
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const [tabDragOver, setTabDragOver] = useState<number | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    index: number;
    pageId: string;
  } | null>(null);

  useEffect(() => {
    const close = () => setContextMenu(null);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, []);

  const cutSet = new Set(cutAfterIndices);
  const selectedCount = selectedPageIds.size;

  return (
    <aside className="w-60 shrink-0 bg-slate-900/90 border-r border-slate-800 flex flex-col h-full select-none">
      {/* Rail Header */}
      <div className="p-2.5 border-b border-slate-800 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-200">
            Pages ({pages.length})
          </span>
          <div className="flex items-center gap-1">
            {selectedCount > 0 && (
              <>
                <button
                  onClick={() => onRotatePages(selectedPageIds)}
                  title="Rotate selected 90°"
                  className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => onDeletePages(selectedPageIds)}
                  title="Delete selected pages"
                  className="p-1 rounded bg-slate-800 hover:bg-rose-600 text-slate-200 hover:text-white cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        </div>

        {(selectedCount > 0 || cutAfterIndices.length > 0) && (
          <div className="flex flex-col gap-1.5">
            {selectedCount > 0 && (
              <button
                onClick={onExtractSelected}
                className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium transition cursor-pointer"
              >
                <FileOutput className="w-3.5 h-3.5" />
                <span>Extract {selectedCount} Page{selectedCount > 1 ? "s" : ""}…</span>
              </button>
            )}
            {cutAfterIndices.length > 0 && (
              <button
                onClick={onSplitNow}
                className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-medium transition cursor-pointer"
              >
                <Scissors className="w-3.5 h-3.5" />
                <span>Split Into {cutAfterIndices.length + 1} PDFs…</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Thumbnails List */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {pages.map((page, index) => {
          const hasCut = cutSet.has(index);
          return (
            <React.Fragment key={page.id}>
              <ThumbnailItem
                page={page}
                index={index}
                sources={sources}
                isActive={index === currentPageIndex}
                isSelected={selectedPageIds.has(page.id)}
                onSelect={onSelectPage}
                onReplacePage={onReplacePage}
                onInsertAfter={onInsertAfter}
                onRotatePage={(id) => onRotatePages(new Set([id]))}
                onDeletePage={(id) => onDeletePages(new Set([id]))}
                onDragStart={(idx) => setDragFrom(idx)}
                onDragOver={(e, idx) => {
                  e.preventDefault();
                  if (e.dataTransfer.types.includes(EGAN_TAB_DRAG_MIME)) {
                    setTabDragOver(idx);
                  } else {
                    setDragOver(idx);
                  }
                }}
                onDrop={(e, idx) => {
                  const droppedTabId = e.dataTransfer.getData(EGAN_TAB_DRAG_MIME);
                  if (droppedTabId) {
                    e.preventDefault();
                    e.stopPropagation();
                    onDropTabAfterIndex?.(droppedTabId, idx);
                  } else if (dragFrom !== null && dragFrom !== idx) {
                    onReorderPages(dragFrom, idx);
                  }
                  setDragFrom(null);
                  setDragOver(null);
                  setTabDragOver(null);
                }}
                isDragOver={tabDragOver === index || (dragOver === index && dragFrom !== index)}
                dragOverLabel={tabDragOver === index ? "Insert tab below" : undefined}
                onContextMenu={(e, idx) => {
                  e.preventDefault();
                  setContextMenu({ x: e.clientX, y: e.clientY, index: idx, pageId: page.id });
                }}
              />

              {/* Scissors Cut Toggle Between Pages */}
              {index < pages.length - 1 && (
                <div className="flex items-center justify-center py-0.5 group/cut">
                  <button
                    onClick={() => onToggleCut(index)}
                    title={hasCut ? "Remove split cut here" : "Cut / split PDF after this page"}
                    className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium transition cursor-pointer ${
                      hasCut
                        ? "bg-amber-500/20 text-amber-300 border border-amber-500/50 w-full justify-center"
                        : "opacity-0 group-hover/cut:opacity-100 text-slate-400 hover:text-amber-300 hover:bg-slate-800"
                    }`}
                  >
                    <Scissors className="w-3 h-3" />
                    <span>{hasCut ? "Split Here" : "Cut"}</span>
                  </button>
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>

      {/* Right-click Context Menu */}
      {contextMenu && (
        <div
          style={{ top: contextMenu.y, left: contextMenu.x }}
          className="fixed z-50 w-52 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl py-1.5 text-xs text-slate-200"
        >
          <button
            onClick={() => {
              onReplacePage(contextMenu.index);
              setContextMenu(null);
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-sky-600 hover:text-white flex items-center gap-2 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Replace Page (PDF/Scan)…</span>
          </button>
          <button
            onClick={() => {
              onInsertAfter(contextMenu.index);
              setContextMenu(null);
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Insert Pages After…</span>
          </button>
          <button
            onClick={() => {
              onRotatePages(new Set([contextMenu.pageId]));
              setContextMenu(null);
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
          >
            <RotateCw className="w-3.5 h-3.5" />
            <span>Rotate 90° Clockwise</span>
          </button>
          {contextMenu.index < pages.length - 1 && (
            <button
              onClick={() => {
                onToggleCut(contextMenu.index);
                setContextMenu(null);
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
            >
              <Scissors className="w-3.5 h-3.5" />
              <span>Toggle Split Cut Below</span>
            </button>
          )}
          <div className="my-1 border-t border-slate-800" />
          <button
            onClick={() => {
              onDeletePages(new Set([contextMenu.pageId]));
              setContextMenu(null);
            }}
            className="w-full px-3 py-1.5 text-left text-rose-400 hover:bg-rose-600 hover:text-white flex items-center gap-2 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete Page</span>
          </button>
        </div>
      )}
    </aside>
  );
};
