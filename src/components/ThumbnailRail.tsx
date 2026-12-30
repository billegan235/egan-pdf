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
import {
  chooseSidebarScrollBehavior,
  computeContainerScrollTopForItem,
} from "../lib/sidebarScroll";
import { EGAN_TAB_DRAG_MIME } from "../lib/tabManager";
import { useDragAutoScroll } from "../lib/useDragAutoScroll";
import { PageThumbnailCanvas } from "./PageThumbnailCanvas";

interface ThumbnailRailProps {
  pages: PageRef[];
  sources: Map<string, SourceAsset>;
  currentPageIndex: number;
  selectedPageIds: Set<string>;
  cutAfterIndices: number[];
  onSelectPage: (index: number, e: React.MouseEvent) => void;
  onReplacePage: (index: number) => void;
  onInsertAt: (insertIndex: number) => void;
  onRotatePages: (ids: Set<string>) => void;
  onDeletePages: (ids: Set<string>) => void;
  onMovePagesToPosition: (ids: Set<string>, targetOneBasedPos: number) => void;
  onMovePagesToGap: (ids: Set<string>, gapIndex: number) => void;
  onDropFilesAtGap: (files: FileList, gapIndex: number) => void;
  onDropTabAtGap?: (tabId: string, gapIndex: number) => void;
  onToggleCut: (afterIndex: number) => void;
  onSplitNow: () => void;
  onExtractSelected: () => void;
  onOpenSavePages: () => void;
  onOpenPageGrid: () => void;
}

export const ThumbnailRail: React.FC<ThumbnailRailProps> = ({
  pages,
  sources,
  currentPageIndex,
  selectedPageIds,
  cutAfterIndices,
  onSelectPage,
  onReplacePage,
  onInsertAt,
  onRotatePages,
  onDeletePages,
  onMovePagesToPosition,
  onMovePagesToGap,
  onDropFilesAtGap,
  onDropTabAtGap,
  onToggleCut,
  onSplitNow,
  onExtractSelected,
  onOpenSavePages,
  onOpenPageGrid,
}) => {
  const scrollListRef = useRef<HTMLDivElement>(null);
  const moveInputRef = useRef<HTMLInputElement>(null);
  const thumbElMapRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const lastSyncedPageKeyRef = useRef<string | null>(null);
  const lastSyncAtRef = useRef<number>(0);
  const { handleContainerDragOver, stopAutoScroll, scrollEdge } = useDragAutoScroll(scrollListRef, {
    edgeZonePx: 110,
    maxStepPx: 26,
  });

  const [draggingIds, setDraggingIds] = useState<Set<string> | null>(null);
  const [activeGapIndex, setActiveGapIndex] = useState<number | null>(null);
  const [activeDragSource, setActiveDragSource] = useState<"pages" | "tab" | "files" | null>(null);

  const [moveTargetInput, setMoveTargetInput] = useState("");
  const [showInsertPanel, setShowInsertPanel] = useState(false);
  const [insertMode, setInsertMode] = useState<"after" | "before">("after");
  const [insertPageInput, setInsertPageInput] = useState("1");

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

  const safeActiveIndex = Math.max(0, Math.min(currentPageIndex, Math.max(0, pages.length - 1)));
  useEffect(() => {
    setInsertPageInput(String(safeActiveIndex + 1));
  }, [safeActiveIndex]);

  useEffect(() => {
    if (draggingIds !== null || pages.length === 0) return;
    const activePage = pages[safeActiveIndex];
    if (!activePage) return;
    const pageKey = `${activePage.id}:${safeActiveIndex}`;
    if (lastSyncedPageKeyRef.current === pageKey) return;

    const container = scrollListRef.current;
    const el = thumbElMapRef.current.get(activePage.id);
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
      padding: 16,
    });
    lastSyncedPageKeyRef.current = pageKey;

    if (targetTop !== null) {
      const now = Date.now();
      const behavior = chooseSidebarScrollBehavior(
        Math.abs(targetTop - container.scrollTop),
        container.clientHeight,
        now - lastSyncAtRef.current
      );
      lastSyncAtRef.current = now;
      container.scrollTo({ top: targetTop, behavior });
    }
  }, [safeActiveIndex, pages, draggingIds]);

  const cutSet = useMemo(() => new Set(cutAfterIndices), [cutAfterIndices]);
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

  const handleMoveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const num = parseInt(moveTargetInput, 10);
    if (Number.isNaN(num) || targetIdsForMove.size === 0) return;
    onMovePagesToPosition(targetIdsForMove, num);
    setMoveTargetInput("");
  };

  const handleInsertByNumberSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseInt(insertPageInput, 10);
    if (Number.isNaN(parsed)) return;
    const clampedPage = Math.max(1, Math.min(parsed, pages.length));
    const idx = insertMode === "before" ? clampedPage - 1 : clampedPage;
    onInsertAt(idx);
  };

  const detectDragSource = (e: React.DragEvent): "pages" | "tab" | "files" => {
    if (e.dataTransfer.types.includes(EGAN_TAB_DRAG_MIME)) return "tab";
    if (e.dataTransfer.types.includes("Files")) return "files";
    return "pages";
  };

  const clearDragState = () => {
    setDraggingIds(null);
    setActiveGapIndex(null);
    setActiveDragSource(null);
    stopAutoScroll();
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

  const getGapLabel = (gapIndex: number): string => {
    if (activeDragSource === "tab") {
      return formatInterPageGapLabel(gapIndex, pages.length, "Insert tab");
    }
    if (activeDragSource === "files") {
      return formatInterPageGapLabel(gapIndex, pages.length, "Insert file");
    }
    const count = draggingIds?.size ?? 1;
    return formatInterPageGapLabel(
      gapIndex,
      pages.length,
      count > 1 ? `Move ${count} pgs` : "Move here"
    );
  };

  const renderGapSlot = (gapIndex: number, cutAfterIndex?: number) => {
    const isDropTarget = activeGapIndex === gapIndex;
    const hasCut = cutAfterIndex !== undefined && cutSet.has(cutAfterIndex);

    return (
      <div
        key={`gap-${gapIndex}`}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          handleContainerDragOver(e);
          setActiveDragSource(detectDragSource(e));
          setActiveGapIndex(gapIndex);
        }}
        onDrop={(e) => handleDropAtGap(e, gapIndex)}
        className={`relative group/gap flex items-center justify-center transition-all ${
          isDropTarget ? "py-2.5" : "py-1"
        }`}
      >
        {isDropTarget ? (
          <div className="w-full relative flex items-center">
            <div className="w-2.5 h-2.5 rounded-full bg-[#a67c3d] shrink-0" />
            <div className="flex-1 h-[3px] bg-[#a67c3d]" />
            <div className="w-2.5 h-2.5 rounded-full bg-[#a67c3d] shrink-0" />
            <span className="absolute left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-[#0c1f33] text-[#fffaf3] text-[10px] font-semibold whitespace-nowrap shadow-md">
              {getGapLabel(gapIndex)}
            </span>
          </div>
        ) : (
          <div className="w-full flex items-center justify-center gap-1 min-h-4">
            <div className="flex-1 h-px bg-transparent group-hover/gap:bg-[#a67c3d]/45 transition-colors" />
            <button
              onClick={() => onInsertAt(gapIndex)}
              title={formatInterPageGapLabel(gapIndex, pages.length, "Insert file")}
              className="opacity-0 group-hover/gap:opacity-100 focus:opacity-100 flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-[#fffaf3] hover:bg-[#0c1f33] text-[#1c1915] hover:text-[#fffaf3] border border-[#cfc4b3] hover:border-[#0c1f33] text-[10px] font-medium transition cursor-pointer shrink-0"
            >
              <Plus className="w-2.5 h-2.5" />
              <span>Insert here</span>
            </button>
            {cutAfterIndex !== undefined && (
              <button
                onClick={() => onToggleCut(cutAfterIndex)}
                title={hasCut ? "Remove split cut here" : "Cut / split PDF after this page"}
                className={`flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-medium transition cursor-pointer shrink-0 ${
                  hasCut
                    ? "bg-[#c4a265]/30 text-[#85602e] border border-[#a67c3d]"
                    : "opacity-0 group-hover/gap:opacity-100 text-[#6b6459] hover:text-[#85602e] hover:bg-[#fffaf3] border border-transparent hover:border-[#cfc4b3]"
                }`}
              >
                <Scissors className="w-2.5 h-2.5" />
                <span>{hasCut ? "Split" : "Cut"}</span>
              </button>
            )}
            <div className="flex-1 h-px bg-transparent group-hover/gap:bg-[#a67c3d]/45 transition-colors" />
          </div>
        )}
      </div>
    );
  };

  return (
    <aside className="w-64 shrink-0 bg-[#ede6d9] border-r border-[#cfc4b3] flex flex-col h-full select-none text-[#1c1915]">
      {/* Rail Header */}
      <div className="p-2.5 border-b border-[#cfc4b3] space-y-2">
        <div className="flex items-center justify-between gap-1.5">
          <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#85602e]">
            Pages ({pages.length})
          </span>
          <div className="flex items-center gap-1">
            {selectedCount > 0 && (
              <>
                <button
                  onClick={() => onRotatePages(selectedPageIds)}
                  title="Rotate selected 90°"
                  className="p-1 bg-[#fffaf3] hover:bg-[#f6f1e8] border border-[#cfc4b3] text-[#1c1915] cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => onDeletePages(selectedPageIds)}
                  title="Delete selected pages"
                  className="p-1 bg-[#fffaf3] hover:bg-[#8f3d32] border border-[#cfc4b3] text-[#8f3d32] hover:text-[#fffaf3] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </>
            )}
            <button
              onClick={() => setShowInsertPanel((v) => !v)}
              title="Insert PDF, Word doc, or image at exact page number"
              className={`h-6 px-2 border text-[11px] font-medium flex items-center gap-1 transition cursor-pointer ${
                showInsertPanel
                  ? "bg-[#0c1f33] border-[#0c1f33] text-[#fffaf3]"
                  : "bg-[#fffaf3] hover:bg-[#f6f1e8] border-[#cfc4b3] text-[#1c1915]"
              }`}
            >
              <FilePlus2 className="w-3 h-3" />
              <span>Insert</span>
            </button>
            <button
              onClick={onOpenPageGrid}
              title="Open full-window Page Grid Organizer"
              className="h-6 px-2 bg-[#fffaf3] hover:bg-[#f6f1e8] border border-[#cfc4b3] text-[#0c1f33] text-[11px] font-medium flex items-center gap-1 transition cursor-pointer"
            >
              <LayoutGrid className="w-3 h-3 text-[#a67c3d]" />
              <span>Grid</span>
            </button>
          </div>
        </div>

        {/* Direct "Move to Page #" Input Selector */}
        {pages.length > 1 && (
          <form
            onSubmit={handleMoveSubmit}
            className="p-1.5 bg-[#f6f1e8] border border-[#cfc4b3] space-y-1.5"
          >
            <div className="flex items-center justify-between text-[10px] text-[#6b6459]">
              <span>
                {selectedCount > 1
                  ? `Move ${selectedCount} selected pages`
                  : `Move Page ${firstSelectedOneBased}`}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onMovePagesToPosition(targetIdsForMove, 1)}
                  title="Move to First Page (Page 1)"
                  className="px-1.5 py-0.5 bg-[#fffaf3] hover:bg-[#ede6d9] border border-[#cfc4b3] text-[#1c1915] cursor-pointer"
                >
                  1st
                </button>
                <button
                  type="button"
                  onClick={() => onMovePagesToPosition(targetIdsForMove, pages.length)}
                  title={`Move to Last Page (Page ${pages.length})`}
                  className="px-1.5 py-0.5 bg-[#fffaf3] hover:bg-[#ede6d9] border border-[#cfc4b3] text-[#1c1915] cursor-pointer"
                >
                  End
                </button>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <span className="text-[11px] text-[#6b6459] shrink-0">to pg</span>
              <input
                ref={moveInputRef}
                type="number"
                min={1}
                max={pages.length}
                value={moveTargetInput}
                onChange={(e) => setMoveTargetInput(e.target.value)}
                placeholder={`1–${pages.length}`}
                aria-label="Target page number"
                className="flex-1 min-w-0 h-6 px-2 bg-[#fffaf3] border border-[#cfc4b3] text-xs text-[#1c1915] focus:outline-none focus:border-[#0c1f33]"
              />
              <button
                type="submit"
                disabled={!moveTargetInput.trim()}
                className="h-6 px-2.5 bg-[#0c1f33] hover:bg-[#16304a] disabled:opacity-40 disabled:pointer-events-none text-[#fffaf3] text-[11px] font-medium flex items-center gap-1 cursor-pointer shrink-0"
              >
                <span>Move</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          </form>
        )}

        {/* Insert File at Exact Page # Form */}
        {showInsertPanel && (
          <form
            onSubmit={handleInsertByNumberSubmit}
            className="p-2 bg-[#fffaf3] border border-[#c4a265] space-y-1.5"
          >
            <div className="text-[10px] font-semibold text-[#85602e]">
              Insert PDF, Word Doc, or Photo
            </div>
            <div className="flex items-center gap-1">
              <select
                value={insertMode}
                onChange={(e) => setInsertMode(e.target.value as "after" | "before")}
                className="h-6 px-1.5 bg-[#f6f1e8] border border-[#cfc4b3] text-[11px] text-[#1c1915]"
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
                className="w-14 h-6 px-1.5 text-center bg-[#f6f1e8] border border-[#cfc4b3] text-xs text-[#1c1915] focus:outline-none focus:border-[#0c1f33]"
              />
              <button
                type="submit"
                className="flex-1 h-6 px-2 bg-[#0c1f33] hover:bg-[#16304a] text-[#fffaf3] text-[11px] font-medium cursor-pointer truncate"
              >
                Choose File…
              </button>
            </div>
          </form>
        )}

        {(pages.length > 1 || selectedCount > 0 || cutAfterIndices.length > 0) && (
          <div className="flex flex-col gap-1.5">
            {pages.length > 1 && (
              <button
                onClick={onOpenSavePages}
                title="Save custom page range (e.g. 2–6) directly as a new PDF"
                className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 bg-[#fffaf3] hover:bg-[#ede6d9] border border-[#c4a265] text-[#0c1f33] text-xs font-semibold transition cursor-pointer"
              >
                <FileOutput className="w-3.5 h-3.5 text-[#2f5d50]" />
                <span>Save Pages…</span>
              </button>
            )}
            {selectedCount > 0 && (
              <button
                onClick={onExtractSelected}
                className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 bg-[#0c1f33] hover:bg-[#16304a] text-[#fffaf3] text-xs font-medium transition cursor-pointer"
              >
                <FileOutput className="w-3.5 h-3.5 text-[#c4a265]" />
                <span>Extract {selectedCount} Page{selectedCount > 1 ? "s" : ""}…</span>
              </button>
            )}
            {cutAfterIndices.length > 0 && (
              <button
                onClick={onSplitNow}
                className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 bg-[#a67c3d] hover:bg-[#85602e] text-[#fffaf3] text-xs font-medium transition cursor-pointer"
              >
                <Scissors className="w-3.5 h-3.5" />
                <span>Split Into {cutAfterIndices.length + 1} PDFs…</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Thumbnails List with Edge Auto-Scroll */}
      <div className="relative flex-1 min-h-0 flex flex-col">
        {scrollEdge === "top" && (
          <div className="pointer-events-none absolute top-0 inset-x-0 h-8 z-20 bg-gradient-to-b from-[#c4a265]/35 to-transparent" />
        )}
        {scrollEdge === "bottom" && (
          <div className="pointer-events-none absolute bottom-0 inset-x-0 h-8 z-20 bg-gradient-to-t from-[#c4a265]/35 to-transparent" />
        )}

        <div
          ref={scrollListRef}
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
            const fallbackGap = activeGapIndex ?? pages.length;
            handleDropAtGap(e, fallbackGap);
          }}
          className="flex-1 overflow-y-auto px-2 py-1"
        >
          {renderGapSlot(0)}

          {pages.map((page, index) => {
            const isActive = index === currentPageIndex;
            const isSelected = selectedPageIds.has(page.id);
            const isBeingDragged = draggingIds?.has(page.id) ?? false;

            return (
              <React.Fragment key={page.id}>
                <div
                  ref={(el) => {
                    if (el) thumbElMapRef.current.set(page.id, el);
                    else thumbElMapRef.current.delete(page.id);
                  }}
                  draggable
                  onDragStart={(e) => {
                    const nextDragSet = selectedPageIds.has(page.id)
                      ? new Set(selectedPageIds)
                      : new Set([page.id]);
                    setDraggingIds(nextDragSet);
                    setActiveDragSource("pages");
                    e.dataTransfer.effectAllowed = "copyMove";
                    e.dataTransfer.setData("text/plain", `page-${index + 1}`);
                  }}
                  onDragEnd={clearDragState}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    handleContainerDragOver(e);
                    setActiveDragSource(detectDragSource(e));
                    const rect = e.currentTarget.getBoundingClientRect();
                    const gap = e.clientY < rect.top + rect.height / 2 ? index : index + 1;
                    setActiveGapIndex(gap);
                  }}
                  onDrop={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const gap = e.clientY < rect.top + rect.height / 2 ? index : index + 1;
                    handleDropAtGap(e, gap);
                  }}
                  onClick={(e) => onSelectPage(index, e)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setContextMenu({ x: e.clientX, y: e.clientY, index, pageId: page.id });
                  }}
                  className={`group relative p-2 transition cursor-pointer border ${
                    isBeingDragged
                      ? "opacity-45 border-dashed border-[#a67c3d] bg-[#c4a265]/15"
                      : isSelected
                        ? "border-2 border-[#c4a265] bg-[#fffaf3]"
                        : isActive
                          ? "border-2 border-[#c4a265] bg-[#fffaf3]"
                          : "border-[#cfc4b3] bg-[#fffaf3]/75 hover:border-[#a67c3d] hover:bg-[#fffaf3]"
                  }`}
                >
                  <PageThumbnailCanvas page={page} sources={sources} targetWidthPx={220} />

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
                    className={`absolute top-3 left-3 z-10 w-5 h-5 flex items-center justify-center border shadow transition cursor-pointer ${
                      isSelected
                        ? "bg-[#0c1f33] border-[#c4a265] text-[#c4a265] opacity-100"
                        : "bg-[#fffaf3]/95 border-[#8a8072] text-transparent opacity-0 group-hover:opacity-100 hover:border-[#0c1f33]"
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" strokeWidth={3} />
                  </button>

                  {/* Hover quick-action strip */}
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="opacity-0 group-hover:opacity-100 transition-opacity absolute top-3 right-3 flex items-center gap-1 bg-[#0c1f33]/95 border border-[#c4a265]/50 p-1 shadow-lg"
                  >
                    <button
                      onClick={() => onReplacePage(index)}
                      title="Replace this page (PDF or scanned image)"
                      className="p-1 hover:bg-[#c4a265] text-[#fffaf3] hover:text-[#0c1f33] cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => onInsertAt(index + 1)}
                      title="Insert PDF or image after this page"
                      className="p-1 hover:bg-[#1e3f60] text-[#fffaf3] cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => onRotatePages(new Set([page.id]))}
                      title="Rotate 90° clockwise"
                      className="p-1 hover:bg-[#1e3f60] text-[#fffaf3] cursor-pointer"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => onDeletePages(new Set([page.id]))}
                      title="Delete page"
                      className="p-1 hover:bg-[#8f3d32] text-[#fffaf3] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="mt-1.5 flex items-center justify-between px-1">
                    <span className={`text-[11px] font-semibold ${isActive ? "text-[#0c1f33]" : "text-[#6b6459]"}`}>
                      Page {index + 1}
                    </span>
                    {page.enhancedImageBytes ? (
                      <span className="text-[10px] px-1.5 py-0.5 bg-[#c4a265]/25 text-[#85602e] font-medium">
                        Cleaned
                      </span>
                    ) : isActive ? (
                      <span className="text-[10px] text-[#85602e] font-semibold">Active</span>
                    ) : null}
                  </div>
                </div>

                {renderGapSlot(index + 1, index < pages.length - 1 ? index : undefined)}
              </React.Fragment>
            );
          })}
        </div>
      </div>

      {/* Right-click Context Menu */}
      {contextMenu && (
        <div
          style={{ top: contextMenu.y, left: contextMenu.x }}
          className="fixed z-50 w-56 bg-[#fffaf3] border border-[#cfc4b3] shadow-2xl py-1.5 text-xs text-[#1c1915]"
        >
          {pages.length > 1 && (
            <button
              onClick={() => {
                onSelectPage(contextMenu.index, {
                  shiftKey: false,
                  metaKey: false,
                  ctrlKey: false,
                } as React.MouseEvent);
                setContextMenu(null);
                window.setTimeout(() => {
                  moveInputRef.current?.focus();
                  moveInputRef.current?.select();
                }, 20);
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-[#0c1f33] hover:text-[#fffaf3] flex items-center gap-2 cursor-pointer"
            >
              <ArrowRight className="w-3.5 h-3.5" />
              <span>Move Page {contextMenu.index + 1} to #…</span>
            </button>
          )}
          <button
            onClick={() => {
              onInsertAt(contextMenu.index);
              setContextMenu(null);
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-[#ede6d9] flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Insert File Before Page {contextMenu.index + 1}…</span>
          </button>
          <button
            onClick={() => {
              onInsertAt(contextMenu.index + 1);
              setContextMenu(null);
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-[#ede6d9] flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Insert File After Page {contextMenu.index + 1}…</span>
          </button>
          <button
            onClick={() => {
              onReplacePage(contextMenu.index);
              setContextMenu(null);
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-[#ede6d9] flex items-center gap-2 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Replace Page (PDF/Scan)…</span>
          </button>
          <button
            onClick={() => {
              onRotatePages(new Set([contextMenu.pageId]));
              setContextMenu(null);
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-[#ede6d9] flex items-center gap-2 cursor-pointer"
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
              className="w-full px-3 py-1.5 text-left hover:bg-[#ede6d9] flex items-center gap-2 cursor-pointer"
            >
              <Scissors className="w-3.5 h-3.5" />
              <span>Toggle Split Cut Below</span>
            </button>
          )}
          <div className="my-1 border-t border-[#d9d0c2]" />
          <button
            onClick={() => {
              onDeletePages(new Set([contextMenu.pageId]));
              setContextMenu(null);
            }}
            className="w-full px-3 py-1.5 text-left text-[#8f3d32] hover:bg-[#8f3d32] hover:text-[#fffaf3] flex items-center gap-2 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete Page</span>
          </button>
        </div>
      )}
    </aside>
  );
};
