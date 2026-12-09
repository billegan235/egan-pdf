import React, { useEffect, useState } from "react";
import {
  AppWindow,
  Building2,
  Download,
  FilePlus2,
  FolderOpen,
  Layers,
  Mail,
  Minimize2,
  PanelLeft,
  PenTool,
  Redo2,
  Save,
  Sparkles,
  Undo2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { ActiveLoanContext } from "../types/pdf";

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
  showAnnotateBar: boolean;
  showEncompass: boolean;
  encompassConnected: boolean;
  activeLoan: ActiveLoanContext | null;
  onOpen: () => void;
  onSave: () => void;
  onSaveAs: () => void;
  onJumpToPage: (pageNumber: number) => void;
  onFitWidth: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onToggleThumbnails: () => void;
  onToggleAnnotateBar: () => void;
  onOpenScanCleanup: () => void;
  onOpenCompress: () => void;
  onOpenAssemble: () => void;
  onToggleEncompass: () => void;
  onOpenSaveEncompass: () => void;
  onEmail: () => void;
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
  showAnnotateBar,
  showEncompass,
  encompassConnected,
  activeLoan,
  onOpen,
  onSave,
  onSaveAs,
  onJumpToPage,
  onFitWidth,
  onZoomIn,
  onZoomOut,
  onUndo,
  onRedo,
  onToggleThumbnails,
  onToggleAnnotateBar,
  onOpenScanCleanup,
  onOpenCompress,
  onOpenAssemble,
  onToggleEncompass,
  onOpenSaveEncompass,
  onEmail,
  onNewWindow,
}) => {
  const [pageInput, setPageInput] = useState(String(currentPage));

  useEffect(() => {
    setPageInput(String(currentPage));
  }, [currentPage]);

  const handlePageSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const num = parseInt(pageInput, 10);
    if (!Number.isNaN(num) && num >= 1 && num <= totalPages) {
      onJumpToPage(num);
    } else {
      setPageInput(String(currentPage));
    }
  };

  return (
    <header className="h-13 shrink-0 bg-slate-900/95 border-b border-slate-800 px-3 flex items-center justify-between gap-2 select-none">
      {/* Left: File & Encompass */}
      <div className="flex items-center gap-1.5 min-w-0">
        <button
          onClick={onOpen}
          title="Open PDF, Word doc, or photo (⌘O)"
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium transition cursor-pointer"
        >
          <FolderOpen className="w-3.5 h-3.5 text-sky-400" />
          <span>Open</span>
        </button>

        {onNewWindow && (
          <button
            onClick={onNewWindow}
            title="New Window (⌘N)"
            className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-300 hover:text-sky-300 transition cursor-pointer"
          >
            <AppWindow className="w-3.5 h-3.5" />
          </button>
        )}

        {hasDocument && (
          <>
            <button
              onClick={onSave}
              title="Save (⌘S)"
              className="relative flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium transition cursor-pointer"
            >
              <Save className="w-3.5 h-3.5 text-emerald-400" />
              <span>Save</span>
              {isDirty && (
                <span className="w-2 h-2 rounded-full bg-amber-400" title="Unsaved changes" />
              )}
            </button>

            <button
              onClick={onSaveAs}
              title="Save As (⌘⇧S)"
              className="flex items-center gap-1 px-2 py-1.5 rounded-lg hover:bg-slate-800 text-slate-300 text-xs font-medium transition cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Save As</span>
            </button>

            <button
              onClick={onOpenSaveEncompass}
              title={
                activeLoan
                  ? `Save to Encompass eFolder (${activeLoan.borrowerName}) — ⌘⌥S`
                  : "Choose Loan & Save to Encompass eFolder (⌘⌥S)"
              }
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 text-xs font-medium transition cursor-pointer"
            >
              <FilePlus2 className="w-3.5 h-3.5 shrink-0" />
              <span>Save to eFolder</span>
            </button>
          </>
        )}

        <div className="h-5 w-px bg-slate-800 mx-0.5" />

        <button
          onClick={onToggleEncompass}
          title="Browse Encompass eFolder (⌘E)"
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
            showEncompass
              ? "bg-sky-600 text-white"
              : "bg-slate-800 hover:bg-slate-700 text-slate-200"
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full ${
              encompassConnected ? "bg-emerald-400" : "bg-slate-500"
            }`}
          />
          <Building2 className="w-3.5 h-3.5" />
          <span>Encompass</span>
        </button>
      </div>

      {/* Center: Navigation, Zoom & Undo */}
      {hasDocument ? (
        <div className="flex items-center gap-1.5">
          <div className="hidden 2xl:block text-xs text-slate-400 truncate max-w-44 mr-1" title={documentName}>
            {documentName}
          </div>

          <form onSubmit={handlePageSubmit} className="flex items-center gap-1 bg-slate-800/80 px-2 py-1 rounded-lg border border-slate-700/70">
            <span className="text-[11px] text-slate-400">Page</span>
            <input
              type="text"
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              onBlur={() => setPageInput(String(currentPage))}
              className="w-9 text-center bg-slate-900 border border-slate-700 rounded text-xs text-slate-100 py-0.5 focus:outline-none focus:border-sky-500"
            />
            <span className="text-[11px] text-slate-400">of {totalPages}</span>
          </form>

          <div className="flex items-center bg-slate-800/80 rounded-lg border border-slate-700/70 p-0.5">
            <button
              onClick={onZoomOut}
              title="Zoom Out (⌘-)"
              className="p-1 rounded hover:bg-slate-700 text-slate-300 cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={onFitWidth}
              title="Fit Width — Single Page Continuous Scroll (⌘9)"
              className={`px-2 py-0.5 rounded text-[11px] font-medium transition cursor-pointer ${
                zoomMode === "fit-width"
                  ? "bg-sky-600 text-white"
                  : "text-slate-300 hover:bg-slate-700"
              }`}
            >
              {zoomMode === "fit-width" ? "Fit Width" : `${Math.round(zoomPercent)}%`}
            </button>
            <button
              onClick={onZoomIn}
              title="Zoom In (⌘+)"
              className="p-1 rounded hover:bg-slate-700 text-slate-300 cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-0.5">
            <button
              onClick={onUndo}
              disabled={!canUndo}
              title="Undo (⌘Z)"
              className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-300 disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={onRedo}
              disabled={!canRedo}
              title="Redo (⌘⇧Z)"
              className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-300 disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      ) : (
        <div className="text-xs font-medium text-slate-400 tracking-wide">
          Egan PDF — Single-Page Continuous Viewer &amp; Document Editor
        </div>
      )}

      {/* Right: Page & Package Tools */}
      {hasDocument ? (
        <div className="flex items-center gap-1">
          <button
            onClick={onToggleThumbnails}
            title="Toggle Page Thumbnails (⌘B)"
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
              showThumbnails
                ? "bg-sky-600/25 text-sky-300 border border-sky-500/40"
                : "bg-slate-800 hover:bg-slate-700 text-slate-200"
            }`}
          >
            <PanelLeft className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Pages</span>
          </button>

          <button
            onClick={onToggleAnnotateBar}
            title="Sign, Stamp, Text, Whiteout & Redact"
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
              showAnnotateBar
                ? "bg-sky-600/25 text-sky-300 border border-sky-500/40"
                : "bg-slate-800 hover:bg-slate-700 text-slate-200"
            }`}
          >
            <PenTool className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Sign &amp; Edit</span>
          </button>

          <button
            onClick={onOpenAssemble}
            title="Assemble from 2nd PDF (Side-by-Side)"
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5 text-indigo-400" />
            <span className="hidden xl:inline">Assemble</span>
          </button>

          <button
            onClick={onOpenScanCleanup}
            title="Clean Up Doc — Remove Blank Pages & Brighten Scans"
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden xl:inline">Clean Up Doc</span>
          </button>

          <button
            onClick={onOpenCompress}
            title="Shrink Under Target MB"
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition cursor-pointer"
          >
            <Minimize2 className="w-3.5 h-3.5 text-emerald-400" />
            <span className="hidden xl:inline">Compress</span>
          </button>

          <button
            onClick={onEmail}
            title="Email PDF"
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition cursor-pointer"
          >
            <Mail className="w-3.5 h-3.5 text-sky-400" />
            <span className="hidden xl:inline">Email</span>
          </button>
        </div>
      ) : (
        <div className="w-24" />
      )}
    </header>
  );
};
