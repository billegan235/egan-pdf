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
      className="h-9 shrink-0 bg-slate-950 border-b border-slate-800 px-2 flex items-center gap-1.5 select-none"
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
      <div className="flex-1 flex items-center gap-1 overflow-x-auto min-w-0 py-0.5">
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
              className={`group flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs max-w-60 shrink-0 cursor-pointer border transition ${
                isDragTarget
                  ? "border-sky-400 bg-sky-500/20 text-white"
                  : isActive
                    ? "bg-slate-800 text-slate-100 border-slate-700 border-t-2 border-t-sky-400 shadow-xs"
                    : "bg-slate-900/70 text-slate-400 border-transparent hover:bg-slate-800/70 hover:text-slate-200"
              }`}
            >
              <FileText
                className={`w-3.5 h-3.5 shrink-0 ${
                  isActive ? "text-sky-400" : "text-slate-500"
                }`}
              />
              <span className="truncate font-medium">{tab.documentName}</span>
              <span className="text-[10px] text-slate-500 shrink-0">
                {tab.pages.length}p
              </span>
              {tab.isDirty && (
                <span
                  className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0"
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
                    className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-indigo-600 text-slate-400 hover:text-white transition cursor-pointer"
                  >
                    <Layers className="w-3 h-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onPopOutTab(tab.id)}
                  title="Pop tab out to new window"
                  className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-slate-700 text-slate-400 hover:text-sky-300 transition cursor-pointer"
                >
                  <ExternalLink className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => onCloseTab(tab.id)}
                  title="Close tab (⌘W)"
                  className="p-0.5 rounded hover:bg-rose-600/80 text-slate-400 hover:text-white transition cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {tabs.length > 1 && (
        <span className="hidden xl:inline text-[11px] text-slate-500 shrink-0 px-1">
          Drag a tab onto the page or thumbnails to combine
        </span>
      )}

      <div className="flex items-center gap-1 shrink-0 pl-1 border-l border-slate-800">
        <button
          type="button"
          onClick={onOpenNewTab}
          title="Open PDF in New Tab (⌘O)"
          className="p-1.5 rounded-md hover:bg-slate-800 text-slate-300 hover:text-white transition cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onOpenNewWindow}
          title="Open New Window (⌘N)"
          className="p-1.5 rounded-md hover:bg-slate-800 text-slate-300 hover:text-sky-300 transition cursor-pointer"
        >
          <AppWindow className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
