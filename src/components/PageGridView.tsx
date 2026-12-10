import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  FileOutput,
  FilePlus2,
  LayoutGrid,
  Plus,
  RefreshCw,
  RotateCw,
  Scissors,
  Trash2,
} from "lucide-react";
import type { PageRef, SourceAsset } from "../types/pdf";
import { formatInterPageGapLabel } from "../lib/pdfEngine";
import { EGAN_TAB_DRAG_MIME } from "../lib/tabManager";
import { useDragAutoScroll } from "../lib/useDragAutoScroll";
import { PageThumbnailCanvas } from "./PageThumbnailCanvas";

interface PageGridViewProps {
  pages: PageRef[];
  sources: Map<string, SourceAsset>;
  currentPageIndex: number;
  selectedPageIds: Set<string>;
  cutAfterIndices: number[];
  onSelectPage: (index: number, e: React.MouseEvent) => void;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onReplacePage: (index: number) => void;
  onInsertAt: (insertIndex: number) => void;
  onRotatePages: (ids: Set<string>) => void;
  onDeletePages: (ids: Set<string>) => void;
  onMovePagesToPosition: (ids: Set<string>, targetOneBasedPos: number) => void;
  onMovePagesToGap: (ids: Set<string>, gapIndex: number) => void;
  onDropFilesAtGap: (files: FileList, gapIndex: number) => void;
  onDropTabAtGap?: (tabId: string, gapIndex: number) => void;
  onSplitNow: () => void;
  onExtractSelected: () => void;
  onJumpAndClose: (pageNumber: number) => void;
  onClose: () => void;
}

type TileSize = "S" | "M" | "L";

const TILE_WIDTHS: Record<TileSize, { minPx: number; renderPx: number }> = {
  S: { minPx: 120, renderPx: 170 },
  M: { minPx: 165, renderPx: 230 },
  L: { minPx: 225, renderPx: 300 },
};

export const PageGridView: React.FC<PageGridViewProps> = ({
  pages,
  sources,
  currentPageIndex,
  selectedPageIds,
  cutAfterIndices,
  onSelectPage,
  onSelectAll,
  onClearSelection,
  onReplacePage,
  onInsertAt,
  onRotatePages,
  onDeletePages,
  onMovePagesToPosition,
  onMovePagesToGap,
  onDropFilesAtGap,
  onDropTabAtGap,
  onSplitNow,
  onExtractSelected,
  onJumpAndClose,
  onClose,
}) => {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const { handleContainerDragOver, stopAutoScroll, scrollEdge } = useDragAutoScroll(
    scrollContainerRef,
    { edgeZonePx: 110, maxStepPx: 28 }
  );

  const [tileSize, setTileSize] = useState<TileSize>("M");
  const [draggingIds, setDraggingIds] = useState<Set<string> | null>(null);
  const [activeGapIndex, setActiveGapIndex] = useState<number | null>(null);
  const [activeDragSource, setActiveDragSource] = useState<"pages" | "tab" | "files" | null>(null);

  const [moveTargetInput, setMoveTargetInput] = useState("");
  const [insertMode, setInsertMode] = useState<"after" | "before">("after");
  const [insertPageInput, setInsertPageInput] = useState("1");

  const safeActiveIndex = Math.max(0, Math.min(currentPageIndex, Math.max(0, pages.length - 1)));
  useEffect(() => {
    setInsertPageInput(String(safeActiveIndex + 1));
  }, [safeActiveIndex]);

  const selectedCount = selectedPageIds.size;
  const targetIdsForMove = useMemo(() => {
    if (selectedCount > 0) return selectedPageIds;
    const activePage = pages[safeActiveIndex];
    return activePage ? new Set([activePage.id]) : new Set<string>();
  }, [selectedCount, selectedPageIds, pages, safeActiveIndex]);

  const firstSelectedOneBased = useMemo(() => {
    const idx = pages.findIndex((p) => targetIdsForMove.has(p.id));
    return idx >= 0 ? idx + 1 : safeActiveIndex + 1;
  }, [pages, targetIdsForMove, safeActiveIndex]);

  const clearDragState = () => {
    setDraggingIds(null);
    setActiveGapIndex(null);
    setActiveDragSource(null);
    stopAutoScroll();
  };

  const detectDragSource = (e: React.DragEvent): "pages" | "tab" | "files" => {
    if (e.dataTransfer.types.includes(EGAN_TAB_DRAG_MIME)) return "tab";
    if (e.dataTransfer.types.includes("Files")) return "files";
    return "pages";
  };

  const handleDropAtGap = (e: React.DragEvent, gapIndex: number) => {
    e.preventDefault();
    e.stopPropagation();
    const droppedTabId = e.dataTransfer.getData(EGAN_TAB_DRAG_MIME);
    if (droppedTabId) {
      onDropTabAtGap?.(droppedTabId, gapIndex);
    } else if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onDropFilesAtGap(e.dataTransfer.files, gapIndex);
    } else if (draggingIds && draggingIds.size > 0) {
      onMovePagesToGap(draggingIds, gapIndex);
    }
    clearDragState();
  };

  const handleMoveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const num = parseInt(moveTargetInput, 10);
    if (Number.isNaN(num) || targetIdsForMove.size === 0) return;
    onMovePagesToPosition(targetIdsForMove, num);
    setMoveTargetInput("");
  };

  const handleInsertSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseInt(insertPageInput, 10);
    if (Number.isNaN(parsed)) return;
    const clampedPage = Math.max(1, Math.min(parsed, pages.length));
    onInsertAt(insertMode === "before" ? clampedPage - 1 : clampedPage);
  };

  const tileConf = TILE_WIDTHS[tileSize];

  return (
    <div className="flex-1 flex flex-col bg-slate-950 overflow-hidden select-none">
      {/* Top Grid Organizer Bar */}
      <div className="shrink-0 bg-slate-900/95 border-b border-slate-800 px-4 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 shrink-0">
          <LayoutGrid className="w-4 h-4 text-sky-400 shrink-0" />
          <span className="text-xs font-semibold text-slate-100">
            Organize Pages ({pages.length})
          </span>
          <div className="flex items-center h-7 rounded-md bg-slate-800/90 border border-slate-700/70 overflow-hidden divide-x divide-slate-700/70 text-[11px]">
            <button
              onClick={onSelectAll}
              className="h-full px-2 text-slate-300 hover:text-white hover:bg-slate-700/80 cursor-pointer"
            >
              Select All
            </button>
            {selectedCount > 0 && (
              <button
                onClick={onClearSelection}
                className="h-full px-2 text-sky-300 hover:text-white hover:bg-slate-700/80 cursor-pointer"
              >
                Clear ({selectedCount})
              </button>
            )}
          </div>
        </div>

        {/* Center Controls: Move to Page # + Insert at Page # + Quick Actions */}
        <div className="flex flex-wrap items-center gap-2">
          {pages.length > 1 && (
            <form
              onSubmit={handleMoveSubmit}
              className="h-8 px-2 flex items-center gap-1.5 rounded-md bg-slate-800/90 border border-slate-700/70"
            >
              <span className="text-xs text-slate-300 whitespace-nowrap">
                {selectedCount > 1 ? `Move ${selectedCount} pgs` : `Move Pg ${firstSelectedOneBased}`}
              </span>
              <span className="text-xs text-slate-500">→</span>
              <input
                type="number"
                min={1}
                max={pages.length}
                value={moveTargetInput}
                onChange={(e) => setMoveTargetInput(e.target.value)}
                placeholder={`1–${pages.length}`}
                aria-label="Target page number in grid"
                className="w-16 h-5 px-1.5 text-center rounded bg-slate-900 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
              />
              <button
                type="submit"
                disabled={!moveTargetInput.trim()}
                className="h-5 px-2 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-40 disabled:pointer-events-none text-white text-[11px] font-medium flex items-center gap-1 cursor-pointer"
              >
                <span>Move</span>
                <ArrowRight className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => onMovePagesToPosition(targetIdsForMove, 1)}
                className="h-5 px-1.5 rounded bg-slate-700/80 hover:bg-slate-700 text-[11px] text-slate-200 cursor-pointer"
              >
                First
              </button>
              <button
                type="button"
                onClick={() => onMovePagesToPosition(targetIdsForMove, pages.length)}
                className="h-5 px-1.5 rounded bg-slate-700/80 hover:bg-slate-700 text-[11px] text-slate-200 cursor-pointer"
              >
                Last
              </button>
            </form>
          )}

          <form
            onSubmit={handleInsertSubmit}
            className="h-8 px-2 flex items-center gap-1.5 rounded-md bg-slate-800/90 border border-slate-700/70"
          >
            <FilePlus2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span className="text-xs text-slate-300">Insert</span>
            <select
              value={insertMode}
              onChange={(e) => setInsertMode(e.target.value as "after" | "before")}
              className="h-5 px-1 rounded bg-slate-900 border border-slate-700 text-[11px] text-slate-100"
            >
              <option value="after">After</option>
              <option value="before">Before</option>
            </select>
            <span className="text-[11px] text-slate-400">Pg</span>
            <input
              type="number"
              min={1}
              max={pages.length}
              value={insertPageInput}
              onChange={(e) => setInsertPageInput(e.target.value)}
              className="w-12 h-5 px-1 text-center rounded bg-slate-900 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
            />
            <button
              type="submit"
              className="h-5 px-2 rounded bg-slate-700 hover:bg-sky-600 text-slate-100 hover:text-white text-[11px] font-medium cursor-pointer"
            >
              File…
            </button>
          </form>

          {selectedCount > 0 && (
            <div className="h-8 flex items-center rounded-md bg-slate-800/90 border border-slate-700/70 overflow-hidden divide-x divide-slate-700/70">
              <button
                onClick={() => onRotatePages(selectedPageIds)}
                className="h-full px-2.5 flex items-center gap-1 text-xs font-medium text-slate-200 hover:bg-slate-700/90 cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>Rotate</span>
              </button>
              <button
                onClick={onExtractSelected}
                className="h-full px-2.5 flex items-center gap-1 text-xs font-medium text-sky-300 hover:bg-slate-700/90 cursor-pointer"
              >
                <FileOutput className="w-3.5 h-3.5" />
                <span>Extract</span>
              </button>
              <button
                onClick={() => onDeletePages(selectedPageIds)}
                className="h-full px-2.5 flex items-center gap-1 text-xs font-medium text-rose-400 hover:bg-rose-600 hover:text-white cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
            </div>
          )}

          {cutAfterIndices.length > 0 && (
            <button
              onClick={onSplitNow}
              className="h-8 px-2.5 rounded-md bg-amber-600 hover:bg-amber-500 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <Scissors className="w-3.5 h-3.5" />
              <span>Split ({cutAfterIndices.length + 1})</span>
            </button>
          )}
        </div>

        {/* Right: Tile Size + Done */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="h-8 flex items-center rounded-md bg-slate-800/90 border border-slate-700/70 overflow-hidden divide-x divide-slate-700/70">
            {(["S", "M", "L"] as TileSize[]).map((sz) => (
              <button
                key={sz}
                onClick={() => setTileSize(sz)}
                title={`${sz === "S" ? "Small" : sz === "M" ? "Medium" : "Large"} tiles`}
                className={`h-full px-2.5 text-xs font-medium cursor-pointer transition ${
                  tileSize === sz
                    ? "bg-sky-600 text-white"
                    : "text-slate-300 hover:bg-slate-700/90"
                }`}
              >
                {sz}
              </button>
            ))}
          </div>

          <button
            onClick={onClose}
            className="h-8 px-3 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Done</span>
          </button>
        </div>
      </div>

      {/* Helper Tip Strip */}
      <div className="shrink-0 px-4 py-1 bg-slate-900/50 border-b border-slate-800/70 text-[11px] text-slate-400 flex items-center justify-between gap-2">
        <span>
          Drag tiles between pages to reorder · Shift-click to select a range · Hover tile edges (`+`) to insert a file between pages · Double-click any tile to open that page
        </span>
        <span className="text-slate-500 shrink-0">Press Esc to close</span>
      </div>

      {/* Visual Page Grid Container */}
      <div className="relative flex-1 min-h-0 flex flex-col">
        {scrollEdge === "top" && (
          <div className="pointer-events-none absolute top-0 inset-x-0 h-10 z-20 bg-gradient-to-b from-sky-500/25 to-transparent" />
        )}
        {scrollEdge === "bottom" && (
          <div className="pointer-events-none absolute bottom-0 inset-x-0 h-10 z-20 bg-gradient-to-t from-sky-500/25 to-transparent" />
        )}

        <div
          ref={scrollContainerRef}
          onDragOver={(e) => {
            e.preventDefault();
            handleContainerDragOver(e);
            setActiveDragSource(detectDragSource(e));
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
              setActiveGapIndex(null);
              stopAutoScroll();
            }
          }}
          onDrop={(e) => {
            handleDropAtGap(e, activeGapIndex ?? pages.length);
          }}
          className="flex-1 overflow-y-auto p-5"
        >
          <div
            className="grid gap-5"
            style={{
              gridTemplateColumns: `repeat(auto-fill, minmax(${tileConf.minPx}px, 1fr))`,
            }}
          >
            {pages.map((page, index) => {
              const isActive = index === currentPageIndex;
              const isSelected = selectedPageIds.has(page.id);
              const isBeingDragged = draggingIds?.has(page.id) ?? false;
              const dropLeft = activeGapIndex === index;
              const dropRight = activeGapIndex === index + 1;

              const actionWord =
                activeDragSource === "tab"
                  ? "Insert tab"
                  : activeDragSource === "files"
                    ? "Insert file"
                    : draggingIds && draggingIds.size > 1
                      ? `Move ${draggingIds.size}`
                      : "Move here";

              return (
                <div
                  key={page.id}
                  draggable
                  onDragStart={(e) => {
                    const nextDragSet = selectedPageIds.has(page.id)
                      ? new Set(selectedPageIds)
                      : new Set([page.id]);
                    setDraggingIds(nextDragSet);
                    setActiveDragSource("pages");
                    e.dataTransfer.effectAllowed = "copyMove";
                    e.dataTransfer.setData("text/plain", `tile-${index + 1}`);
                  }}
                  onDragEnd={clearDragState}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    handleContainerDragOver(e);
                    setActiveDragSource(detectDragSource(e));
                    const rect = e.currentTarget.getBoundingClientRect();
                    const gap = e.clientX < rect.left + rect.width / 2 ? index : index + 1;
                    setActiveGapIndex(gap);
                  }}
                  onDrop={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const gap = e.clientX < rect.left + rect.width / 2 ? index : index + 1;
                    handleDropAtGap(e, gap);
                  }}
                  onClick={(e) => onSelectPage(index, e)}
                  onDoubleClick={() => onJumpAndClose(index + 1)}
                  className={`group relative rounded-xl p-2.5 transition cursor-grab active:cursor-grabbing border ${
                    isBeingDragged
                      ? "opacity-40 border-dashed border-sky-400 bg-sky-500/10"
                      : isSelected
                        ? "border-sky-500 bg-sky-500/15 ring-2 ring-sky-500/40"
                        : isActive
                          ? "border-slate-500 bg-slate-800/80"
                          : "border-slate-800/80 bg-slate-900/60 hover:border-slate-600 hover:bg-slate-800/60"
                  }`}
                >
                  {/* Visual Vertical Drop Bar: Before / After this Tile */}
                  {dropLeft && (
                    <div className="pointer-events-none absolute -left-3 top-0 bottom-0 z-30 flex flex-col items-center">
                      <div className="w-2.5 h-2.5 rounded-full bg-sky-400 shadow-[0_0_8px_#38bdf8]" />
                      <div className="w-[3px] flex-1 bg-sky-400 shadow-[0_0_10px_#38bdf8]" />
                      <div className="w-2.5 h-2.5 rounded-full bg-sky-400 shadow-[0_0_8px_#38bdf8]" />
                      <span className="absolute top-1/2 -translate-y-1/2 px-2 py-0.5 rounded-full bg-sky-500 text-slate-950 text-[10px] font-semibold whitespace-nowrap shadow-lg">
                        {formatInterPageGapLabel(index, pages.length, actionWord)}
                      </span>
                    </div>
                  )}

                  {dropRight && (
                    <div className="pointer-events-none absolute -right-3 top-0 bottom-0 z-30 flex flex-col items-center">
                      <div className="w-2.5 h-2.5 rounded-full bg-sky-400 shadow-[0_0_8px_#38bdf8]" />
                      <div className="w-[3px] flex-1 bg-sky-400 shadow-[0_0_10px_#38bdf8]" />
                      <div className="w-2.5 h-2.5 rounded-full bg-sky-400 shadow-[0_0_8px_#38bdf8]" />
                      <span className="absolute top-1/2 -translate-y-1/2 px-2 py-0.5 rounded-full bg-sky-500 text-slate-950 text-[10px] font-semibold whitespace-nowrap shadow-lg">
                        {formatInterPageGapLabel(index + 1, pages.length, actionWord)}
                      </span>
                    </div>
                  )}

                  {/* Edge Insert '+' Buttons on Hover */}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onInsertAt(index);
                    }}
                    title={`Insert file before Page ${index + 1}`}
                    className="opacity-0 group-hover:opacity-100 absolute -left-2.5 top-1/2 -translate-y-1/2 z-20 w-5 h-5 rounded-full bg-slate-800 hover:bg-sky-500 text-slate-200 hover:text-slate-950 border border-slate-600 flex items-center justify-center shadow transition cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onInsertAt(index + 1);
                    }}
                    title={`Insert file after Page ${index + 1}`}
                    className="opacity-0 group-hover:opacity-100 absolute -right-2.5 top-1/2 -translate-y-1/2 z-20 w-5 h-5 rounded-full bg-slate-800 hover:bg-sky-500 text-slate-200 hover:text-slate-950 border border-slate-600 flex items-center justify-center shadow transition cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                  </button>

                  {/* Top-Right Hover Quick Actions */}
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="opacity-0 group-hover:opacity-100 transition-opacity absolute top-3.5 right-3.5 z-10 flex items-center gap-1 bg-slate-950/90 backdrop-blur border border-slate-700 rounded-lg p-1 shadow-lg"
                  >
                    <button
                      onClick={() => onReplacePage(index)}
                      title="Replace Page"
                      className="p-1 rounded hover:bg-sky-600 text-slate-200 hover:text-white cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                    </button>
                    <button
                      onClick={() => onRotatePages(new Set([page.id]))}
                      title="Rotate 90°"
                      className="p-1 rounded hover:bg-slate-700 text-slate-200 cursor-pointer"
                    >
                      <RotateCw className="w-3 h-3" />
                    </button>
                    <button
                      onClick={() => onDeletePages(new Set([page.id]))}
                      title="Delete Page"
                      className="p-1 rounded hover:bg-rose-600 text-slate-200 hover:text-white cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>

                  <PageThumbnailCanvas
                    page={page}
                    sources={sources}
                    targetWidthPx={tileConf.renderPx}
                  />

                  <div className="mt-2 flex items-center justify-between px-0.5">
                    <span className="text-xs font-medium text-slate-200">
                      Page {index + 1}
                    </span>
                    {isActive && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-700 text-slate-300">
                        Current
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
