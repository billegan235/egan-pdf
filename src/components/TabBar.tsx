import React, { useState } from "react";
import { AppWindow, ExternalLink, FileText, Layers, Plus, X } from "lucide-react";
import { EGAN_TAB_DRAG_MIME } from "../lib/tabManager";
import type { DocumentTab } from "../types/pdf";

interface TabBarProps {
  tabs: DocumentTab[];
  activeTabId: string | null;
  onSelectTab: (id: string) => void;
  onCloseTab: (id: string) => void;
  onReorderTabs: (fromId: string, toId: string) => void;
  onPopOutTab: (id: string) => void;
  onCombineTab: (id: string) => void;
  onOpenNewTab: () => void;
  onOpenNewWindow: () => void;
  onDroppedFiles: (files: FileList) => void;
}

export const TabBar: React.FC<TabBarProps> = ({
  tabs,
  activeTabId,
  onSelectTab,
  onCloseTab,
  onReorderTabs,
  onPopOutTab,
  onCombineTab,
  onOpenNewTab,
  onOpenNewWindow,
  onDroppedFiles,
}) => {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  if (tabs.length === 0) return null;

  return (
    <div
      className="h-[38px] shrink-0 chrome-tab-bar border-b px-2.5 pt-1.5 flex items-end gap-1.5 select-none"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
        }
      }}
      onDrop={(e) => {
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          e.preventDefault();
          onDroppedFiles(e.dataTransfer.files);
        }
      }}
    >
      <div className="flex-1 flex items-end gap-0.5 overflow-x-auto no-scrollbar min-w-0">
        {tabs.map((tab, idx) => {
          const isActive = tab.id === activeTabId;
          const isDragTarget = dragOverId === tab.id && draggingId !== tab.id;
          return (
            <div
              key={tab.id}
              draggable
              onDragStart={(e) => {
                setDraggingId(tab.id);
                e.dataTransfer.effectAllowed = "copyMove";
                e.dataTransfer.setData(EGAN_TAB_DRAG_MIME, tab.id);
                e.dataTransfer.setData("text/plain", tab.documentName);
              }}
              onDragEnd={() => {
                setDraggingId(null);
                setDragOverId(null);
              }}
              onDragOver={(e) => {
                if (e.dataTransfer.types.includes(EGAN_TAB_DRAG_MIME)) {
                  e.preventDefault();
                  setDragOverId(tab.id);
                }
              }}
              onDragLeave={() => {
                if (dragOverId === tab.id) setDragOverId(null);
              }}
              onDrop={(e) => {
                const droppedTabId = e.dataTransfer.getData(EGAN_TAB_DRAG_MIME);
                if (droppedTabId) {
                  e.preventDefault();
                  e.stopPropagation();
                  onReorderTabs(droppedTabId, tab.id);
                }
                setDraggingId(null);
                setDragOverId(null);
              }}
              onClick={() => onSelectTab(tab.id)}
              onMouseDown={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  onCloseTab(tab.id);
                }
              }}
              title={`${tab.documentPath || tab.documentName} (${tab.pages.length} page${
                tab.pages.length === 1 ? "" : "s"
              })${idx < 9 ? ` · ⌘${idx + 1}` : ""} · Drag onto page or thumbnails to combine`}
              className={`chrome-doc-tab group flex items-center gap-1.5 pl-3 pr-2 text-xs max-w-60 shrink-0 cursor-pointer ${
                isDragTarget
                  ? "border-[#a67c3d] bg-[#c4a265]/25 text-[#0c1f33] h-[31px]"
                  : isActive
                    ? "is-active h-[32px] font-semibold"
                    : "h-[31px] font-medium"
              }`}
            >
              <FileText
                className={`w-3.5 h-3.5 shrink-0 ${
                  isActive ? "text-[#a67c3d]" : "text-[#6b6459]"
                }`}
              />
              <span className="truncate">{tab.documentName}</span>
              <span className="text-[10px] text-[#6b6459] shrink-0">
                {tab.pages.length}p
              </span>
              {tab.isDirty && (
                <span
                  className="w-1.5 h-1.5 rounded-full bg-[#c4a265] shrink-0"
                  title="Unsaved changes"
                />
              )}

              <div
                onClick={(e) => e.stopPropagation()}
                className="flex items-center gap-0.5 ml-0.5 shrink-0"
              >
                {!isActive && (
                  <button
                    type="button"
                    onClick={() => onCombineTab(tab.id)}
                    title={`Insert or combine pages from "${tab.documentName}" into current document`}
                    className="opacity-0 group-hover:opacity-100 p-0.5 rounded-full hover:bg-[#0c1f33] text-[#6b6459] hover:text-[#fffaf3] transition cursor-pointer"
                  >
                    <Layers className="w-3 h-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onPopOutTab(tab.id)}
                  title="Pop tab out to new window"
                  className="opacity-0 group-hover:opacity-100 p-0.5 rounded-full hover:bg-[#dfd6c7] text-[#6b6459] hover:text-[#0c1f33] transition cursor-pointer"
                >
                  <ExternalLink className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => onCloseTab(tab.id)}
                  title="Close tab (⌘W)"
                  className="p-0.5 rounded-full hover:bg-[#8f3d32]/15 text-[#6b6459] hover:text-[#8f3d32] transition cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>
          );
        })}

        <button
          type="button"
          onClick={onOpenNewTab}
          title="Open PDF in New Tab (⌘O)"
          aria-label="Open PDF in New Tab"
          className="w-6 h-6 mb-1 ml-1 shrink-0 rounded-full hover:bg-[#ebe4d6] text-[#6b6459] hover:text-[#1c1915] flex items-center justify-center transition cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>

      {tabs.length > 1 && (
        <span className="hidden xl:inline self-center text-[11px] text-[#85602e] shrink-0 px-1">
          Drag a tab onto page or thumbnails to combine
        </span>
      )}

      <div className="flex items-center self-center shrink-0 pl-1.5 border-l border-[#cfc4b3]">
        <button
          type="button"
          onClick={onOpenNewWindow}
          title="Open New Window (⌘N)"
          className="p-1.5 border border-transparent hover:border-[#cfc4b3] hover:bg-[#fffaf3] text-[#6b6459] hover:text-[#0c1f33] transition cursor-pointer"
        >
          <AppWindow className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
