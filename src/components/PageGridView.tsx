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
import { computeContainerScrollTopForItem } from "../lib/sidebarScroll";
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
  onOpenSavePages: () => void;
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
  onOpenSavePages,
  onJumpAndClose,
  onClose,
}) => {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const tileElMapRef = useRef<Map<string, HTMLDivElement>>(new Map());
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

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      const activePage = pages[safeActiveIndex];
      const container = scrollContainerRef.current;
      const el = activePage ? tileElMapRef.current.get(activePage.id) : undefined;
      if (!container || !el) return;
      const containerRect = container.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      const itemTopInContainer = container.scrollTop + (elRect.top - containerRect.top);
      const targetTop = computeContainerScrollTopForItem({
        containerScrollTop: container.scrollTop,
        containerHeight: container.clientHeight,
        containerScrollHeight: container.scrollHeight,
        itemTopInContainer,
        itemHeight: elRect.height,
        padding: 24,
      });
      if (targetTop !== null) {
        container.scrollTo({ top: targetTop, behavior: "auto" });
      }
    });
    return () => window.cancelAnimationFrame(raf);
    // Intentionally center only on mount when opening Grid View
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
    <div className="flex-1 flex flex-col bg-[#f6f1e8] overflow-hidden select-none text-[#1c1915]">
      {/* Top Grid Organizer Bar */}
      <div className="shrink-0 bg-[#ede6d9] border-b border-[#cfc4b3] px-4 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 shrink-0">
          <LayoutGrid className="w-4 h-4 text-[#a67c3d] shrink-0" />
          <span className="font-egan-display text-sm font-bold text-[#0c1f33]">
            Organize Pages ({pages.length})
          </span>
          <div className="flex items-center h-7 bg-[#fffaf3] border border-[#cfc4b3] overflow-hidden divide-x divide-[#cfc4b3] text-[11px]">
            <button
              onClick={onSelectAll}
              className="h-full px-2 text-[#1c1915] hover:bg-[#f6f1e8] cursor-pointer"
            >
              Select All
            </button>
            {selectedCount > 0 && (
              <button
                onClick={onClearSelection}
                className="h-full px-2 text-[#85602e] font-semibold hover:bg-[#f6f1e8] cursor-pointer"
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
              className="h-8 px-2 flex items-center gap-1.5 bg-[#fffaf3] border border-[#cfc4b3]"
            >
              <span className="text-xs text-[#6b6459] whitespace-nowrap">
                {selectedCount > 1 ? `Move ${selectedCount} pgs` : `Move Pg ${firstSelectedOneBased}`}
              </span>
              <span className="text-xs text-[#6b6459]">&rarr;</span>
              <input
                type="number"
                min={1}
                max={pages.length}
                value={moveTargetInput}
                onChange={(e) => setMoveTargetInput(e.target.value)}
                placeholder={`1–${pages.length}`}
                aria-label="Target page number in grid"
                className="w-16 h-5 px-1.5 text-center bg-[#f6f1e8] border border-[#cfc4b3] text-xs text-[#1c1915] focus:outline-none focus:border-[#0c1f33]"
              />
              <button
                type="submit"
                disabled={!moveTargetInput.trim()}
                className="h-5 px-2 bg-[#0c1f33] hover:bg-[#16304a] disabled:opacity-40 disabled:pointer-events-none text-[#fffaf3] text-[11px] font-medium flex items-center gap-1 cursor-pointer"
              >
                <span>Move</span>
                <ArrowRight className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => onMovePagesToPosition(targetIdsForMove, 1)}
                className="h-5 px-1.5 bg-[#ede6d9] hover:bg-[#dfd6c7] border border-[#cfc4b3] text-[11px] text-[#1c1915] cursor-pointer"
              >
                First
              </button>
              <button
                type="button"
                onClick={() => onMovePagesToPosition(targetIdsForMove, pages.length)}
                className="h-5 px-1.5 bg-[#ede6d9] hover:bg-[#dfd6c7] border border-[#cfc4b3] text-[11px] text-[#1c1915] cursor-pointer"
              >
                Last
              </button>
            </form>
          )}

          <form
            onSubmit={handleInsertSubmit}
            className="h-8 px-2 flex items-center gap-1.5 bg-[#fffaf3] border border-[#cfc4b3]"
          >
            <FilePlus2 className="w-3.5 h-3.5 text-[#a67c3d] shrink-0" />
            <span className="text-xs text-[#6b6459]">Insert</span>
            <select
              value={insertMode}
              onChange={(e) => setInsertMode(e.target.value as "after" | "before")}
              className="h-5 px-1 bg-[#f6f1e8] border border-[#cfc4b3] text-[11px] text-[#1c1915]"
            >
              <option value="after">After</option>
              <option value="before">Before</option>
            </select>
            <span className="text-[11px] text-[#6b6459]">Pg</span>
            <input
              type="number"
              min={1}
              max={pages.length}
              value={insertPageInput}
              onChange={(e) => setInsertPageInput(e.target.value)}
              className="w-12 h-5 px-1 text-center bg-[#f6f1e8] border border-[#cfc4b3] text-xs text-[#1c1915] focus:outline-none focus:border-[#0c1f33]"
            />
            <button
              type="submit"
              className="h-5 px-2 bg-[#0c1f33] hover:bg-[#16304a] text-[#fffaf3] text-[11px] font-medium cursor-pointer"
            >
              File…
            </button>
          </form>

          {pages.length > 1 && (
            <button
              onClick={onOpenSavePages}
              title="Save custom page range (e.g. 2–6) directly as a new PDF"
              className="h-8 px-2.5 bg-[#0c1f33] hover:bg-[#16304a] border border-[#c4a265] text-[#fffaf3] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <FileOutput className="w-3.5 h-3.5 text-[#c4a265]" />
              <span>Save Pages…</span>
            </button>
          )}

          {selectedCount > 0 && (
            <div className="h-8 flex items-center bg-[#fffaf3] border border-[#cfc4b3] overflow-hidden divide-x divide-[#cfc4b3]">
              <button
                onClick={() => onRotatePages(selectedPageIds)}
                className="h-full px-2.5 flex items-center gap-1 text-xs font-medium text-[#1c1915] hover:bg-[#ede6d9] cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>Rotate</span>
              </button>
              <button
                onClick={onExtractSelected}
                className="h-full px-2.5 flex items-center gap-1 text-xs font-medium text-[#2f5d50] hover:bg-[#ede6d9] cursor-pointer"
              >
                <FileOutput className="w-3.5 h-3.5" />
                <span>Extract</span>
              </button>
              <button
                onClick={() => onDeletePages(selectedPageIds)}
                className="h-full px-2.5 flex items-center gap-1 text-xs font-medium text-[#8f3d32] hover:bg-[#8f3d32] hover:text-[#fffaf3] cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
            </div>
          )}

          {cutAfterIndices.length > 0 && (
            <button
              onClick={onSplitNow}
              className="h-8 px-2.5 bg-[#a67c3d] hover:bg-[#85602e] text-[#fffaf3] text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <Scissors className="w-3.5 h-3.5" />
              <span>Split ({cutAfterIndices.length + 1})</span>
            </button>
          )}
        </div>

        {/* Right: Tile Size + Done */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="h-8 flex items-center bg-[#fffaf3] border border-[#cfc4b3] overflow-hidden divide-x divide-[#cfc4b3]">
            {(["S", "M", "L"] as TileSize[]).map((sz) => (
              <button
                key={sz}
                onClick={() => setTileSize(sz)}
                title={`${sz === "S" ? "Small" : sz === "M" ? "Medium" : "Large"} tiles`}
                className={`h-full px-2.5 text-xs font-medium cursor-pointer transition ${
                  tileSize === sz
                    ? "bg-[#c4a265] text-[#0c1f33] font-bold"
                    : "text-[#6b6459] hover:bg-[#ede6d9] hover:text-[#1c1915]"
                }`}
              >
                {sz}
              </button>
            ))}
          </div>

          <button
            onClick={onClose}
            className="h-8 px-3 bg-[#0c1f33] hover:bg-[#16304a] border border-[#c4a265] text-[#fffaf3] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5 text-[#c4a265]" />
            <span>Done</span>
          </button>
        </div>
      </div>

      {/* Helper Tip Strip */}
      <div className="shrink-0 px-4 py-1 bg-[#fffaf3] border-b border-[#d9d0c2] text-[11px] text-[#6b6459] flex items-center justify-between gap-2">
        <span>
          Click checkboxes to pick pages &middot; Shift-click a range &middot; Ctrl/Cmd-click to add/remove &middot; Drag tiles to reorder &middot; Double-click any tile to open
        </span>
        <span className="text-[#85602e] shrink-0">Press Esc to close</span>
      </div>

      {/* Visual Page Grid Container */}
      <div className="relative flex-1 min-h-0 flex flex-col">
        {scrollEdge === "top" && (
          <div className="pointer-events-none absolute top-0 inset-x-0 h-10 z-20 bg-gradient-to-b from-[#c4a265]/35 to-transparent" />
        )}
        {scrollEdge === "bottom" && (
          <div className="pointer-events-none absolute bottom-0 inset-x-0 h-10 z-20 bg-gradient-to-t from-[#c4a265]/35 to-transparent" />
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
                  ref={(el) => {
                    if (el) tileElMapRef.current.set(page.id, el);
                    else tileElMapRef.current.delete(page.id);
                  }}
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
                  className={`group relative p-2.5 transition cursor-grab active:cursor-grabbing border shadow-sm ${
                    isBeingDragged
                      ? "opacity-40 border-dashed border-[#a67c3d] bg-[#c4a265]/15"
                      : isSelected
                        ? "border-2 border-[#c4a265] bg-[#fffaf3] ring-1 ring-[#c4a265]/50"
                        : isActive
                          ? "border-2 border-[#c4a265] bg-[#fffaf3]"
                          : "border-[#cfc4b3] bg-[#fffaf3] hover:border-[#a67c3d]"
                  }`}
                >
                  {/* Visual Vertical Drop Bar: Before / After this Tile */}
                  {dropLeft && (
                    <div className="pointer-events-none absolute -left-3 top-0 bottom-0 z-30 flex flex-col items-center">
                      <div className="w-2.5 h-2.5 rounded-full bg-[#a67c3d]" />
                      <div className="w-[3px] flex-1 bg-[#a67c3d]" />
                      <div className="w-2.5 h-2.5 rounded-full bg-[#a67c3d]" />
                      <span className="absolute top-1/2 -translate-y-1/2 px-2 py-0.5 rounded-full bg-[#0c1f33] text-[#fffaf3] text-[10px] font-semibold whitespace-nowrap shadow-lg">
                        {formatInterPageGapLabel(index, pages.length, actionWord)}
                      </span>
                    </div>
                  )}

                  {dropRight && (
                    <div className="pointer-events-none absolute -right-3 top-0 bottom-0 z-30 flex flex-col items-center">
                      <div className="w-2.5 h-2.5 rounded-full bg-[#a67c3d]" />
                      <div className="w-[3px] flex-1 bg-[#a67c3d]" />
                      <div className="w-2.5 h-2.5 rounded-full bg-[#a67c3d]" />
                      <span className="absolute top-1/2 -translate-y-1/2 px-2 py-0.5 rounded-full bg-[#0c1f33] text-[#fffaf3] text-[10px] font-semibold whitespace-nowrap shadow-lg">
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
                    className="opacity-0 group-hover:opacity-100 absolute -left-2.5 top-1/2 -translate-y-1/2 z-20 w-5 h-5 rounded-full bg-[#0c1f33] hover:bg-[#c4a265] text-[#fffaf3] hover:text-[#0c1f33] border border-[#c4a265] flex items-center justify-center shadow transition cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onInsertAt(index + 1);
                    }}
                    title={`Insert file after Page ${index + 1}`}
                    className="opacity-0 group-hover:opacity-100 absolute -right-2.5 top-1/2 -translate-y-1/2 z-20 w-5 h-5 rounded-full bg-[#0c1f33] hover:bg-[#c4a265] text-[#fffaf3] hover:text-[#0c1f33] border border-[#c4a265] flex items-center justify-center shadow transition cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                  </button>

                  {/* Top-Left Clickable Selection Checkbox (no Ctrl/Cmd key needed) */}
                  <button
                    type="button"
                    aria-label={isSelected ? `Deselect Page ${index + 1}` : `Select Page ${index + 1}`}
                    aria-pressed={isSelected}
                    title={isSelected ? `Uncheck Page ${index + 1}` : `Check Page ${index + 1} (multi-select)`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectPage(index, {
                        shiftKey: e.shiftKey,
                        metaKey: true,
                        ctrlKey: true,
                      } as React.MouseEvent);
                    }}
                    onDoubleClick={(e) => e.stopPropagation()}
                    className={`absolute top-3.5 left-3.5 z-20 w-5 h-5 flex items-center justify-center border shadow transition cursor-pointer ${
                      isSelected
                        ? "bg-[#0c1f33] border-[#c4a265] text-[#c4a265] opacity-100"
                        : "bg-[#fffaf3]/95 border-[#8a8072] text-transparent opacity-80 group-hover:opacity-100 hover:border-[#0c1f33]"
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" strokeWidth={3} />
                  </button>

                  {/* Top-Right Hover Quick Actions */}
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="opacity-0 group-hover:opacity-100 transition-opacity absolute top-3.5 right-3.5 z-10 flex items-center gap-1 bg-[#0c1f33]/95 border border-[#c4a265]/50 p-1 shadow-lg"
                  >
                    <button
                      onClick={() => onReplacePage(index)}
                      title="Replace Page"
                      className="p-1 hover:bg-[#c4a265] text-[#fffaf3] hover:text-[#0c1f33] cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                    </button>
                    <button
                      onClick={() => onRotatePages(new Set([page.id]))}
                      title="Rotate 90°"
                      className="p-1 hover:bg-[#1e3f60] text-[#fffaf3] cursor-pointer"
                    >
                      <RotateCw className="w-3 h-3" />
                    </button>
                    <button
                      onClick={() => onDeletePages(new Set([page.id]))}
                      title="Delete Page"
                      className="p-1 hover:bg-[#8f3d32] text-[#fffaf3] cursor-pointer"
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
                    <span className="text-xs font-semibold text-[#1c1915]">
                      Page {index + 1}
                    </span>
                    {isActive && (
                      <span className="text-[10px] px-1.5 py-0.5 bg-[#ede6d9] border border-[#cfc4b3] text-[#85602e] font-semibold">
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
