import React, { useEffect, useRef, useState } from "react";
import {
  Building2,
  ChevronDown,
  FilePlus2,
  FolderOpen,
  Layers,
  LayoutGrid,
  Mail,
  Mic,
  Minimize2,
  PanelLeft,
  PenTool,
  Redo2,
  Save,
  Sparkles,
  Undo2,
  Wand2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { RecentFileEntry } from "../../electron/types";
import type { ActiveLoanContext } from "../types/pdf";
import { RecentFilesList } from "./RecentFilesList";

interface TopBarProps {
  hasDocument: boolean;
  documentName: string;
  isDirty: boolean;
  currentPage: number;
  totalPages: number;
  zoomMode: "fit-width" | "custom";
  zoomPercent: number;
  canUndo: boolean;
  canRedo: boolean;
  showThumbnails: boolean;
  showPageGrid: boolean;
  showAnnotateBar: boolean;
  showEncompass: boolean;
  encompassConnected: boolean;
  activeLoan: ActiveLoanContext | null;
  recentFiles: RecentFileEntry[];
  onOpen: () => void;
  onOpenRecent: (filePath: string) => void;
  onClearRecents: () => void;
  onSave: () => void;
  onSaveAs: () => void;
  onJumpToPage: (pageNumber: number) => void;
  onFitWidth: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onToggleThumbnails: () => void;
  onTogglePageGrid: () => void;
  onToggleAnnotateBar: () => void;
  onOpenScanCleanup: () => void;
  onOpenCompress: () => void;
  onOpenAssemble: () => void;
  onToggleEncompass: () => void;
  onOpenSaveEncompass: () => void;
  onEmail: () => void;
  aiConfigured: boolean;
  showAiBar: boolean;
  liveVoiceActive: boolean;
  onToggleAiBar: () => void;
  onToggleLiveVoice: () => void;
  onNewWindow?: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  hasDocument,
  documentName,
  isDirty,
  currentPage,
  totalPages,
  zoomMode,
  zoomPercent,
  canUndo,
  canRedo,
  showThumbnails,
  showPageGrid,
  showAnnotateBar,
  showEncompass,
  encompassConnected,
  activeLoan,
  recentFiles,
  onOpen,
  onOpenRecent,
  onClearRecents,
  onSave,
  onSaveAs,
  onJumpToPage,
  onFitWidth,
  onZoomIn,
  onZoomOut,
  onUndo,
  onRedo,
  onToggleThumbnails,
  onTogglePageGrid,
  onToggleAnnotateBar,
  onOpenScanCleanup,
  onOpenCompress,
  onOpenAssemble,
  onToggleEncompass,
  onOpenSaveEncompass,
  onEmail,
  aiConfigured,
  showAiBar,
  liveVoiceActive,
  onToggleAiBar,
  onToggleLiveVoice,
  onNewWindow: _onNewWindow,
}) => {
  const [pageInput, setPageInput] = useState(String(currentPage));
  const [showRecentsMenu, setShowRecentsMenu] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const openGroupRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setPageInput(String(currentPage));
  }, [currentPage]);

  useEffect(() => {
    if (!showRecentsMenu) return;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (openGroupRef.current?.contains(target) || popoverRef.current?.contains(target)) {
        return;
      }
      setShowRecentsMenu(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowRecentsMenu(false);
    };
    const onResize = () => setShowRecentsMenu(false);
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onResize);

    return () => {
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onResize);
    };
  }, [showRecentsMenu]);

  const toggleRecentsMenu = () => {
    if (showRecentsMenu) {
      setShowRecentsMenu(false);
      return;
    }
    const rect = openGroupRef.current?.getBoundingClientRect();
    if (rect) {
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - 328));
      setMenuPos({ top: rect.bottom + 6, left });
    }
    setShowRecentsMenu(true);
  };

  const handlePageSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const num = parseInt(pageInput, 10);
    if (!Number.isNaN(num) && num >= 1 && num <= totalPages) {
      onJumpToPage(num);
    } else {
      setPageInput(String(currentPage));
    }
  };

  const renderAiPill = () => (
    <div className="h-8 flex items-center rounded-md bg-slate-800/90 border border-slate-700/70 overflow-hidden divide-x divide-slate-700/70 shrink-0">
      <button
        onClick={onToggleAiBar}
        title="Open Smart AI Command Bar (⌘K)"
        className={`h-full px-2.5 flex items-center gap-1.5 text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
          showAiBar
            ? "bg-sky-600 text-white"
            : "hover:bg-slate-700/90 text-slate-200"
        }`}
      >
        <Wand2 className={`w-3.5 h-3.5 shrink-0 ${aiConfigured ? "text-sky-300" : "text-slate-400"}`} />
        <span>AI</span>
      </button>
      <button
        onClick={onToggleLiveVoice}
        title={liveVoiceActive ? "Stop Live Gemini Voice" : "Talk with Live Gemini Voice"}
        aria-label="Live Voice Mic"
        className={`h-full px-2 flex items-center justify-center transition cursor-pointer ${
          liveVoiceActive
            ? "bg-rose-600 text-white animate-pulse"
            : "hover:bg-slate-700/90 text-slate-300 hover:text-white"
        }`}
      >
        <Mic className="w-3.5 h-3.5 shrink-0" />
      </button>
    </div>
  );

  return (
    <>
    <header className="h-12 shrink-0 bg-slate-900/95 border-b border-slate-800 px-3 flex items-center justify-between gap-2 select-none overflow-x-auto no-scrollbar">
      {/* Left: File & Encompass */}
      <div className="flex items-center gap-1.5 shrink-0">
        <div
          ref={openGroupRef}
          className="flex items-center h-8 rounded-md bg-slate-800/90 border border-slate-700/70 overflow-hidden divide-x divide-slate-700/70 shrink-0"
        >
          <button
            onClick={() => {
              setShowRecentsMenu(false);
              onOpen();
            }}
            title="Open PDF, Word doc, or photo (⌘O)"
            className="h-full px-2.5 flex items-center gap-1.5 hover:bg-slate-700/90 text-slate-100 text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span>Open</span>
          </button>
          <button
            onClick={toggleRecentsMenu}
            title="Open Recent (Last 20 Files)"
            aria-expanded={showRecentsMenu}
            aria-label="Open Recent Files"
            className={`h-full px-1.5 flex items-center justify-center transition cursor-pointer ${
              showRecentsMenu
                ? "bg-sky-600 text-white"
                : "hover:bg-slate-700/90 text-slate-300 hover:text-white"
            }`}
          >
            <ChevronDown className="w-3.5 h-3.5 shrink-0" />
          </button>
        </div>

        {hasDocument && (
          <>
            <div className="flex items-center h-8 rounded-md bg-slate-800/90 border border-slate-700/70 overflow-hidden divide-x divide-slate-700/70 shrink-0">
              <button
                onClick={onSave}
                title="Save (⌘S)"
                className="h-full px-2.5 flex items-center gap-1.5 hover:bg-slate-700/90 text-slate-100 text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer"
              >
                <Save className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>Save</span>
                {isDirty && (
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0"
                    title="Unsaved changes"
                  />
                )}
              </button>

              <button
                onClick={onSaveAs}
                title="Save As (⌘⇧S)"
                className="h-full px-2.5 flex items-center hover:bg-slate-700/90 text-slate-300 hover:text-white text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer"
              >
                <span>Save As</span>
              </button>
            </div>

            <button
              onClick={onOpenSaveEncompass}
              title={
                activeLoan
                  ? `Save to Encompass eFolder (${activeLoan.borrowerName}) — ⌘⌥S`
                  : "Choose Loan & Save to Encompass eFolder (⌘⌥S)"
              }
              className="h-8 px-2.5 flex items-center gap-1.5 rounded-md bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer"
            >
              <FilePlus2 className="w-3.5 h-3.5 shrink-0" />
              <span>Save to eFolder</span>
            </button>
          </>
        )}

        <button
          onClick={onToggleEncompass}
          title="Browse Encompass eFolder (⌘E)"
          className={`h-8 px-2.5 flex items-center gap-1.5 rounded-md border text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
            showEncompass
              ? "bg-sky-600 border-sky-500 text-white"
              : "bg-slate-800/90 hover:bg-slate-700/90 border-slate-700/70 text-slate-200"
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              encompassConnected ? "bg-emerald-400" : "bg-slate-500"
            }`}
          />
          <Building2 className="w-3.5 h-3.5 shrink-0" />
          <span>Encompass</span>
        </button>
      </div>

      {/* Center: Navigation, Zoom & Undo */}
      {hasDocument ? (
        <div className="flex items-center gap-1.5 shrink-0">
          <div
            className="hidden 2xl:block text-xs text-slate-400 truncate max-w-44 mr-1"
            title={documentName}
          >
            {documentName}
          </div>

          <form
            onSubmit={handlePageSubmit}
            className="h-8 px-2 flex items-center gap-1.5 rounded-md bg-slate-800/90 border border-slate-700/70 whitespace-nowrap shrink-0"
          >
            <input
              type="text"
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              onBlur={() => setPageInput(String(currentPage))}
              aria-label="Current page"
              className="w-8 h-5 text-center bg-slate-900 border border-slate-700 rounded text-xs font-medium text-slate-100 leading-none focus:outline-none focus:border-sky-500"
            />
            <span className="text-xs font-medium leading-none text-slate-400 whitespace-nowrap">
              / {totalPages}
            </span>
          </form>

          <div className="h-8 flex items-center rounded-md bg-slate-800/90 border border-slate-700/70 overflow-hidden divide-x divide-slate-700/70 shrink-0">
            <button
              onClick={onZoomOut}
              title="Zoom Out (⌘-)"
              className="h-full px-2 flex items-center justify-center hover:bg-slate-700/90 text-slate-300 shrink-0 transition cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5 shrink-0" />
            </button>
            <button
              onClick={onFitWidth}
              title="Fit Width — Single Page Continuous Scroll (⌘9)"
              className={`h-full px-2.5 flex items-center justify-center text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
                zoomMode === "fit-width"
                  ? "bg-sky-600 text-white"
                  : "text-slate-200 hover:bg-slate-700/90"
              }`}
            >
              {zoomMode === "fit-width" ? "Fit Width" : `${Math.round(zoomPercent)}%`}
            </button>
            <button
              onClick={onZoomIn}
              title="Zoom In (⌘+)"
              className="h-full px-2 flex items-center justify-center hover:bg-slate-700/90 text-slate-300 shrink-0 transition cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5 shrink-0" />
            </button>
          </div>

          <div className="h-8 flex items-center rounded-md bg-slate-800/90 border border-slate-700/70 overflow-hidden divide-x divide-slate-700/70 shrink-0">
            <button
              onClick={onUndo}
              disabled={!canUndo}
              title="Undo (⌘Z)"
              className="h-full px-2 flex items-center justify-center hover:bg-slate-700/90 text-slate-300 disabled:opacity-30 disabled:pointer-events-none shrink-0 transition cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5 shrink-0" />
            </button>
            <button
              onClick={onRedo}
              disabled={!canRedo}
              title="Redo (⌘⇧Z)"
              className="h-full px-2 flex items-center justify-center hover:bg-slate-700/90 text-slate-300 disabled:opacity-30 disabled:pointer-events-none shrink-0 transition cursor-pointer"
            >
              <Redo2 className="w-3.5 h-3.5 shrink-0" />
            </button>
          </div>
        </div>
      ) : (
        <div className="text-xs font-medium leading-none text-slate-400 tracking-wide whitespace-nowrap shrink-0">
          Egan PDF — Single-Page Continuous Viewer &amp; Document Editor
        </div>
      )}

      {/* Right: Page & Package Tools */}
      {hasDocument ? (
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="h-8 flex items-center rounded-md bg-slate-800/90 border border-slate-700/70 overflow-hidden divide-x divide-slate-700/70 shrink-0">
            <button
              onClick={onToggleThumbnails}
              title="Toggle Page Thumbnails (⌘B)"
              className={`h-full px-2.5 flex items-center gap-1.5 text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
                showThumbnails && !showPageGrid
                  ? "bg-sky-600/25 text-sky-300"
                  : "text-slate-200 hover:bg-slate-700/90"
              }`}
            >
              <PanelLeft className="w-3.5 h-3.5 shrink-0" />
              <span>Pages</span>
            </button>
            <button
              onClick={onTogglePageGrid}
              title="Open Visual Page Grid Organizer"
              className={`h-full px-2.5 flex items-center gap-1.5 text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
                showPageGrid
                  ? "bg-sky-600 text-white"
                  : "text-slate-200 hover:bg-slate-700/90"
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
              <span>Grid</span>
            </button>
          </div>

          <button
            onClick={onToggleAnnotateBar}
            title="Show / Hide Markup Bar (Highlight, Shapes, Text, Sign, Redact)"
            className={`h-8 px-2.5 flex items-center gap-1.5 rounded-md border text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
              showAnnotateBar
                ? "bg-sky-600/25 text-sky-300 border-sky-500/40"
                : "bg-slate-800/90 hover:bg-slate-700/90 border-slate-700/70 text-slate-200"
            }`}
          >
            <PenTool className="w-3.5 h-3.5 shrink-0" />
            <span>Markup</span>
          </button>

          <div className="h-8 flex items-center rounded-md bg-slate-800/90 border border-slate-700/70 overflow-hidden divide-x divide-slate-700/70 shrink-0">
            <button
              onClick={onOpenAssemble}
              title="Assemble from 2nd PDF (Side-by-Side)"
              className="h-full px-2.5 flex items-center gap-1.5 hover:bg-slate-700/90 text-slate-200 text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
              <span>Assemble</span>
            </button>

            <button
              onClick={onOpenScanCleanup}
              title="Clean Up Doc — Remove Blank Pages & Brighten Scans"
              className="h-full px-2.5 flex items-center gap-1.5 hover:bg-slate-700/90 text-slate-200 text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>Clean Up</span>
            </button>

            <button
              onClick={onOpenCompress}
              title="Shrink Under Target MB"
              className="h-full px-2.5 flex items-center gap-1.5 hover:bg-slate-700/90 text-slate-200 text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer"
            >
              <Minimize2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>Compress</span>
            </button>
          </div>

          <button
            onClick={onEmail}
            title="Email PDF"
            className="h-8 px-2.5 flex items-center gap-1.5 rounded-md bg-slate-800/90 hover:bg-slate-700/90 border border-slate-700/70 text-slate-200 text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer"
          >
            <Mail className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span>Email</span>
          </button>

          {renderAiPill()}
        </div>
      ) : (
        <div className="flex items-center shrink-0">{renderAiPill()}</div>
      )}
    </header>

    {showRecentsMenu && menuPos && (
      <div
        ref={popoverRef}
        style={{ top: menuPos.top, left: menuPos.left }}
        className="fixed z-50 w-80 rounded-xl border border-slate-700/90 bg-slate-900 shadow-2xl shadow-black/70 overflow-hidden"
      >
        <RecentFilesList
          entries={recentFiles}
          maxHeightClass="max-h-[380px]"
          showCountCap
          onSelect={(filePath) => {
            setShowRecentsMenu(false);
            onOpenRecent(filePath);
          }}
          onClear={() => {
            setShowRecentsMenu(false);
            onClearRecents();
          }}
        />
      </div>
    )}
    </>
  );
};
