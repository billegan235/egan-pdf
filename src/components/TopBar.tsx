import React, { useEffect, useRef, useState } from "react";
import {
  Building2,
  ChevronDown,
  FilePlus2,
  FolderOpen,
  Inbox,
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
  Wrench,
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
  showOutlook: boolean;
  outlookConnected: boolean;
  onToggleOutlook: () => void;
  aiConfigured: boolean;
  showAiBar: boolean;
  liveVoiceActive: boolean;
  onToggleAiBar: () => void;
  onToggleLiveVoice: () => void;
  onNewWindow?: () => void;
}

type ActiveMenu = "recents" | "save" | "tools" | null;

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
  showOutlook,
  outlookConnected,
  onToggleOutlook,
  aiConfigured,
  showAiBar,
  liveVoiceActive,
  onToggleAiBar,
  onToggleLiveVoice,
  onNewWindow: _onNewWindow,
}) => {
  const [pageInput, setPageInput] = useState(String(currentPage));
  const [openMenu, setOpenMenu] = useState<ActiveMenu>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);

  const openGroupRef = useRef<HTMLDivElement>(null);
  const saveGroupRef = useRef<HTMLDivElement>(null);
  const toolsButtonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setPageInput(String(currentPage));
  }, [currentPage]);

  useEffect(() => {
    if (!openMenu) return;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        openGroupRef.current?.contains(target) ||
        saveGroupRef.current?.contains(target) ||
        toolsButtonRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      setOpenMenu(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenMenu(null);
    };
    const onResize = () => setOpenMenu(null);
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onResize);
    };
  }, [openMenu]);

  const toggleAnchoredMenu = (
    menu: Exclude<ActiveMenu, null>,
    anchorEl: HTMLElement | null,
    menuWidth: number
  ) => {
    if (openMenu === menu) {
      setOpenMenu(null);
      return;
    }
    const rect = anchorEl?.getBoundingClientRect();
    if (rect) {
      const preferredLeft =
        menu === "tools" ? rect.right - menuWidth : rect.left;
      const left = Math.max(8, Math.min(preferredLeft, window.innerWidth - menuWidth - 8));
      setMenuPos({ top: rect.bottom + 6, left });
    }
    setOpenMenu(menu);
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
    <div
      className={`h-8 flex items-center rounded-md border overflow-hidden divide-x divide-sky-500/30 shrink-0 ${
        showAiBar
          ? "bg-sky-600/25 border-sky-500/60"
          : "bg-sky-500/15 border-sky-500/40"
      }`}
    >
      <button
        onClick={() => {
          setOpenMenu(null);
          onToggleAiBar();
        }}
        title="Open Smart AI Command Bar (⌘K)"
        className={`h-full px-2 flex items-center gap-1 text-xs font-semibold leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
          showAiBar ? "bg-sky-600 text-white" : "hover:bg-sky-500/25 text-sky-200"
        }`}
      >
        <Wand2
          className={`w-3.5 h-3.5 shrink-0 ${
            showAiBar ? "text-white" : aiConfigured ? "text-sky-300" : "text-amber-300"
          }`}
        />
        <span>AI</span>
      </button>
      <button
        onClick={() => {
          setOpenMenu(null);
          onToggleLiveVoice();
        }}
        title={liveVoiceActive ? "Stop Live Gemini Voice" : "Talk with Live Gemini Voice"}
        aria-label="Live Voice Mic"
        className={`h-full px-2 flex items-center justify-center transition cursor-pointer ${
          liveVoiceActive
            ? "bg-rose-600 text-white animate-pulse"
            : "hover:bg-sky-500/25 text-sky-300 hover:text-white"
        }`}
      >
        <Mic className="w-3.5 h-3.5 shrink-0" />
      </button>
    </div>
  );

  return (
    <>
      <header className="h-12 shrink-0 bg-slate-900/95 border-b border-slate-800 px-2.5 flex items-center justify-between gap-1.5 select-none overflow-hidden">
        {/* Left: AI (pinned left & slim), Open, Save, Encompass */}
        <div className="flex items-center gap-1.5 shrink-0">
          {renderAiPill()}

          <div
            ref={openGroupRef}
            className="flex items-center h-8 rounded-md bg-slate-800/90 border border-slate-700/70 overflow-hidden divide-x divide-slate-700/70 shrink-0"
          >
            <button
              onClick={() => {
                setOpenMenu(null);
                onOpen();
              }}
              title="Open PDF, Word doc, or photo (⌘O)"
              className="h-full px-2 flex items-center gap-1.5 hover:bg-slate-700/90 text-slate-100 text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span>Open</span>
            </button>
            <button
              onClick={() => toggleAnchoredMenu("recents", openGroupRef.current, 320)}
              title="Open Recent (Last 20 Files)"
              aria-expanded={openMenu === "recents"}
              aria-label="Open Recent Files"
              className={`h-full px-1.5 flex items-center justify-center transition cursor-pointer ${
                openMenu === "recents"
                  ? "bg-sky-600 text-white"
                  : "hover:bg-slate-700/90 text-slate-300 hover:text-white"
              }`}
            >
              <ChevronDown className="w-3.5 h-3.5 shrink-0" />
            </button>
          </div>

          {hasDocument && (
            <>
              <div
                ref={saveGroupRef}
                className="flex items-center h-8 rounded-md bg-slate-800/90 border border-slate-700/70 overflow-hidden divide-x divide-slate-700/70 shrink-0"
              >
                <button
                  onClick={() => {
                    setOpenMenu(null);
                    onSave();
                  }}
                  title="Save (⌘S)"
                  className="h-full px-2 flex items-center gap-1.5 hover:bg-slate-700/90 text-slate-100 text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer"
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
                  onClick={() => toggleAnchoredMenu("save", saveGroupRef.current, 210)}
                  title="Save As & Export options"
                  aria-expanded={openMenu === "save"}
                  aria-label="Save options"
                  className={`h-full px-1.5 flex items-center justify-center transition cursor-pointer ${
                    openMenu === "save"
                      ? "bg-sky-600 text-white"
                      : "hover:bg-slate-700/90 text-slate-300 hover:text-white"
                  }`}
                >
                  <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                </button>
              </div>

              <button
                onClick={onOpenSaveEncompass}
                title={
                  activeLoan
                    ? `Save to Encompass eFolder (${activeLoan.borrowerName}) — ⌘⌥S`
                    : "Choose Loan & Save to Encompass eFolder (⌘⌥S)"
                }
                className="h-8 px-2 flex items-center gap-1.5 rounded-md bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer"
              >
                <FilePlus2 className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden xl:inline">Save to</span>
                <span>eFolder</span>
              </button>
            </>
          )}

          <button
            onClick={onToggleEncompass}
            title="Browse Encompass eFolder (⌘E)"
            className={`h-8 px-2 flex items-center gap-1.5 rounded-md border text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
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
            <span className="hidden lg:inline">Encompass</span>
          </button>

          {!hasDocument && (
            <button
              onClick={onToggleOutlook}
              title="Search Outlook Email Attachments & Pull PDFs (⌘⇧M)"
              className={`h-8 px-2.5 flex items-center gap-1.5 rounded-md border text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
                showOutlook
                  ? "bg-sky-600 border-sky-500 text-white"
                  : "bg-slate-800/90 hover:bg-slate-700/90 border-slate-700/70 text-slate-200"
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  outlookConnected ? "bg-emerald-400" : "bg-slate-500"
                }`}
              />
              <Inbox className="w-3.5 h-3.5 shrink-0" />
              <span>Outlook</span>
            </button>
          )}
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
              className="h-8 px-2 flex items-center gap-1 rounded-md bg-slate-800/90 border border-slate-700/70 whitespace-nowrap shrink-0"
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
                className="h-full px-1.5 flex items-center justify-center hover:bg-slate-700/90 text-slate-300 shrink-0 transition cursor-pointer"
              >
                <ZoomOut className="w-3.5 h-3.5 shrink-0" />
              </button>
              <button
                onClick={onFitWidth}
                title="Fit Width — Single Page Continuous Scroll (⌘9)"
                className={`h-full px-2 flex items-center justify-center text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
                  zoomMode === "fit-width"
                    ? "bg-sky-600 text-white"
                    : "text-slate-200 hover:bg-slate-700/90"
                }`}
              >
                {zoomMode === "fit-width" ? "Fit" : `${Math.round(zoomPercent)}%`}
              </button>
              <button
                onClick={onZoomIn}
                title="Zoom In (⌘+)"
                className="h-full px-1.5 flex items-center justify-center hover:bg-slate-700/90 text-slate-300 shrink-0 transition cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5 shrink-0" />
              </button>
            </div>

            <div className="h-8 flex items-center rounded-md bg-slate-800/90 border border-slate-700/70 overflow-hidden divide-x divide-slate-700/70 shrink-0">
              <button
                onClick={onUndo}
                disabled={!canUndo}
                title="Undo (⌘Z)"
                className="h-full px-1.5 flex items-center justify-center hover:bg-slate-700/90 text-slate-300 disabled:opacity-30 disabled:pointer-events-none shrink-0 transition cursor-pointer"
              >
                <Undo2 className="w-3.5 h-3.5 shrink-0" />
              </button>
              <button
                onClick={onRedo}
                disabled={!canRedo}
                title="Redo (⌘⇧Z)"
                className="h-full px-1.5 flex items-center justify-center hover:bg-slate-700/90 text-slate-300 disabled:opacity-30 disabled:pointer-events-none shrink-0 transition cursor-pointer"
              >
                <Redo2 className="w-3.5 h-3.5 shrink-0" />
              </button>
            </div>
          </div>
        ) : (
          <div className="text-xs font-medium leading-none text-slate-400 tracking-wide whitespace-nowrap truncate">
            Egan PDF — Single-Page Continuous Viewer &amp; Document Editor
          </div>
        )}

        {/* Right: Pages / Grid, Markup, Tools Menu */}
        {hasDocument ? (
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="h-8 flex items-center rounded-md bg-slate-800/90 border border-slate-700/70 overflow-hidden divide-x divide-slate-700/70 shrink-0">
              <button
                onClick={onToggleThumbnails}
                title="Toggle Page Thumbnails (⌘B)"
                className={`h-full px-2 flex items-center gap-1.5 text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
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
                className={`h-full px-2 flex items-center gap-1.5 text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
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
              className={`h-8 px-2 flex items-center gap-1.5 rounded-md border text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
                showAnnotateBar
                  ? "bg-sky-600/25 text-sky-300 border-sky-500/40"
                  : "bg-slate-800/90 hover:bg-slate-700/90 border-slate-700/70 text-slate-200"
              }`}
            >
              <PenTool className="w-3.5 h-3.5 shrink-0" />
              <span>Markup</span>
            </button>

            <button
              ref={toolsButtonRef}
              onClick={() => toggleAnchoredMenu("tools", toolsButtonRef.current, 256)}
              aria-expanded={openMenu === "tools"}
              title="Assemble, Clean Up Scans, Compress PDF"
              className={`h-8 px-2 flex items-center gap-1.5 rounded-md border text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
                openMenu === "tools"
                  ? "bg-sky-600 border-sky-500 text-white"
                  : "bg-slate-800/90 hover:bg-slate-700/90 border-slate-700/70 text-slate-200"
              }`}
            >
              <Wrench className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>Tools</span>
              <ChevronDown className="w-3.5 h-3.5 shrink-0" />
            </button>

            <div className="h-8 flex items-center rounded-md bg-slate-800/90 border border-slate-700/70 overflow-hidden divide-x divide-slate-700/70 shrink-0">
              <button
                onClick={onEmail}
                title="Draft Email with Final PDF Attached"
                className="h-full px-2 flex items-center gap-1.5 hover:bg-slate-700/90 text-slate-100 text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer"
              >
                <Mail className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                <span>Email</span>
              </button>
              <button
                onClick={onToggleOutlook}
                title="Search Outlook Email Attachments (⌘⇧M)"
                aria-label="Outlook Inbox Attachments"
                className={`h-full px-2 flex items-center gap-1 transition cursor-pointer ${
                  showOutlook
                    ? "bg-sky-600 text-white"
                    : "hover:bg-slate-700/90 text-slate-200"
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    outlookConnected ? "bg-emerald-400" : "bg-slate-500"
                  }`}
                />
                <Inbox className="w-3.5 h-3.5 shrink-0" />
              </button>
            </div>
          </div>
        ) : (
          <div className="w-16 shrink-0" />
        )}
      </header>

      {/* Open Recent Dropdown */}
      {openMenu === "recents" && menuPos && (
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
              setOpenMenu(null);
              onOpenRecent(filePath);
            }}
            onClear={() => {
              setOpenMenu(null);
              onClearRecents();
            }}
          />
        </div>
      )}

      {/* Save Options Dropdown */}
      {openMenu === "save" && menuPos && (
        <div
          ref={popoverRef}
          style={{ top: menuPos.top, left: menuPos.left }}
          className="fixed z-50 w-56 rounded-xl border border-slate-700/90 bg-slate-900 p-1.5 shadow-2xl shadow-black/70 space-y-0.5 text-xs"
        >
          <button
            onClick={() => {
              setOpenMenu(null);
              onSaveAs();
            }}
            className="w-full px-3 py-2 rounded-lg hover:bg-slate-800 flex items-center justify-between text-slate-100 cursor-pointer"
          >
            <span>Save As…</span>
            <span className="text-[10px] text-slate-400">⌘⇧S</span>
          </button>
          <button
            onClick={() => {
              setOpenMenu(null);
              onOpenSaveEncompass();
            }}
            className="w-full px-3 py-2 rounded-lg hover:bg-slate-800 flex items-center justify-between text-emerald-300 cursor-pointer"
          >
            <span>Save to eFolder…</span>
            <span className="text-[10px] text-slate-400">⌘⌥S</span>
          </button>
          <div className="my-1 border-t border-slate-800" />
          <button
            onClick={() => {
              setOpenMenu(null);
              onEmail();
            }}
            className="w-full px-3 py-2 rounded-lg hover:bg-slate-800 flex items-center gap-2 text-slate-200 cursor-pointer"
          >
            <Mail className="w-3.5 h-3.5 text-sky-400" />
            <span>Email PDF…</span>
          </button>
        </div>
      )}

      {/* Tools Dropdown */}
      {openMenu === "tools" && menuPos && (
        <div
          ref={popoverRef}
          style={{ top: menuPos.top, left: menuPos.left }}
          className="fixed z-50 w-64 rounded-xl border border-slate-700/90 bg-slate-900 p-1.5 shadow-2xl shadow-black/70 space-y-0.5 text-xs"
        >
          <button
            onClick={() => {
              setOpenMenu(null);
              onOpenAssemble();
            }}
            className="w-full px-3 py-2 rounded-lg hover:bg-slate-800 flex items-start gap-2.5 text-left cursor-pointer"
          >
            <Layers className="w-4 h-4 text-indigo-400 mt-0.5 shrink-0" />
            <div>
              <div className="font-medium text-slate-100">Assemble From 2nd PDF</div>
              <div className="text-[11px] text-slate-400">Side-by-side page picker &amp; merge</div>
            </div>
          </button>

          <button
            onClick={() => {
              setOpenMenu(null);
              onOpenScanCleanup();
            }}
            className="w-full px-3 py-2 rounded-lg hover:bg-slate-800 flex items-start gap-2.5 text-left cursor-pointer"
          >
            <Sparkles className="w-4 h-4 text-amber-400 mt-0.5 shrink-0" />
            <div>
              <div className="font-medium text-slate-100">Clean Up Scans</div>
              <div className="text-[11px] text-slate-400">Remove blanks &amp; brighten pages</div>
            </div>
          </button>

          <button
            onClick={() => {
              setOpenMenu(null);
              onOpenCompress();
            }}
            className="w-full px-3 py-2 rounded-lg hover:bg-slate-800 flex items-start gap-2.5 text-left cursor-pointer"
          >
            <Minimize2 className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
            <div>
              <div className="font-medium text-slate-100">Compress PDF</div>
              <div className="text-[11px] text-slate-400">Shrink file under portal MB limit</div>
            </div>
          </button>

          <div className="my-1 border-t border-slate-800" />

          <button
            onClick={() => {
              setOpenMenu(null);
              onEmail();
            }}
            className="w-full px-3 py-2 rounded-lg hover:bg-slate-800 flex items-center gap-2.5 text-left cursor-pointer"
          >
            <Mail className="w-4 h-4 text-sky-400 shrink-0" />
            <div className="font-medium text-slate-100">Email PDF…</div>
          </button>
        </div>
      )}
    </>
  );
};
