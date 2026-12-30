import React, { useEffect, useRef, useState } from "react";
import {
  Building2,
  ChevronDown,
  FileOutput,
  FilePlus2,
  FileSignature,
  FolderOpen,
  Inbox,
  Layers,
  LayoutGrid,
  Mail,
  Mic,
  Minimize2,
  PanelLeft,
  PenTool,
  Printer,
  Redo2,
  Save,
  Shield,
  ShieldAlert,
  ShieldCheck,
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
  undoCount?: number;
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
  onSavePages: () => void;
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
  onPrint: () => void;
  isPrinting?: boolean;
  onSendESign?: () => void;
  isSendingESign?: boolean;
  showOutlook: boolean;
  outlookConnected: boolean;
  onToggleOutlook: () => void;
  aiConfigured: boolean;
  showAiBar: boolean;
  liveVoiceActive: boolean;
  onToggleAiBar: () => void;
  onToggleLiveVoice: () => void;
  onNewWindow?: () => void;
  safetyState?: "off" | "safe" | "disarmed" | "trusted" | "caution" | "high";
  onOpenSafetyModal?: () => void;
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
  undoCount = 0,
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
  onSavePages,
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
  onPrint,
  isPrinting = false,
  onSendESign,
  isSendingESign = false,
  showOutlook,
  outlookConnected,
  onToggleOutlook,
  aiConfigured,
  showAiBar,
  liveVoiceActive,
  onToggleAiBar,
  onToggleLiveVoice,
  onNewWindow: _onNewWindow,
  safetyState = "safe",
  onOpenSafetyModal,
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
    <div className="flex items-center gap-1 shrink-0">
      <button
        onClick={() => {
          setOpenMenu(null);
          onToggleAiBar();
        }}
        title="Open Smart AI Text & Signature Audit Bar (⌘K — no mic needed)"
        className={`h-8 px-2.5 flex items-center gap-1.5 border text-xs font-semibold leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
          showAiBar
            ? "bg-[#c4a265] border-[#c4a265] text-[#0c1f33]"
            : "bg-[#c4a265]/15 hover:bg-[#c4a265]/25 border-[#c4a265]/45 text-[#f3dfb8]"
        }`}
      >
        <Wand2
          className={`w-3.5 h-3.5 shrink-0 ${
            showAiBar ? "text-[#0c1f33]" : aiConfigured ? "text-[#c4a265]" : "text-[#e2c792]"
          }`}
        />
        <span>AI</span>
      </button>
      <button
        onClick={() => {
          setOpenMenu(null);
          onToggleLiveVoice();
        }}
        title={liveVoiceActive ? "Stop Live Gemini Voice" : "Talk Live with Gemini Voice (uses microphone)"}
        aria-label="Live Voice Mic"
        className={`h-8 px-2 flex items-center justify-center border transition cursor-pointer ${
          liveVoiceActive
            ? "bg-[#8f3d32] border-[#c4a265] text-[#fffaf3] animate-pulse"
            : "bg-[#16304a] hover:bg-[#1e3f60] border-[#c4a265]/40 text-[#c4a265] hover:text-[#fffaf3]"
        }`}
      >
        <Mic className="w-3.5 h-3.5 shrink-0" />
      </button>
    </div>
  );

  return (
    <>
      <header className="min-h-12 py-1.5 shrink-0 bg-[#0c1f33] border-b-2 border-[#c4a265] px-2 flex flex-wrap items-center justify-between gap-1.5 select-none text-[#fffaf3]">
        {/* Left: Brand Logo, AI, Open, Save, Encompass */}
        <div className="flex flex-wrap items-center gap-1 min-w-0">
          <img
            src="./efg-logo.png"
            alt="Egan Financial Group"
            width={28}
            height={28}
            className="w-7 h-7 shrink-0 border border-[#c4a265]/40 bg-[#0c1f33]"
            title="Egan PDF — Egan Financial Group"
          />
          {renderAiPill()}

          <div
            ref={openGroupRef}
            className="flex items-center h-8 bg-[#16304a] border border-[#c4a265]/35 overflow-hidden divide-x divide-[#c4a265]/25 shrink-0"
          >
            <button
              onClick={() => {
                setOpenMenu(null);
                onOpen();
              }}
              title="Open PDF, Word doc, or photo (⌘O)"
              className="h-full px-2 flex items-center gap-1.5 hover:bg-[#1e3f60] text-[#fffaf3] text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5 text-[#c4a265] shrink-0" />
              <span>Open</span>
            </button>
            <button
              onClick={() => toggleAnchoredMenu("recents", openGroupRef.current, 320)}
              title="Open Recent (Last 20 Files)"
              aria-expanded={openMenu === "recents"}
              aria-label="Open Recent Files"
              className={`h-full px-1.5 flex items-center justify-center transition cursor-pointer ${
                openMenu === "recents"
                  ? "bg-[#c4a265] text-[#0c1f33]"
                  : "hover:bg-[#1e3f60] text-[#cfc4b3] hover:text-[#fffaf3]"
              }`}
            >
              <ChevronDown className="w-3.5 h-3.5 shrink-0" />
            </button>
          </div>

          {hasDocument && (
            <>
              <div
                ref={saveGroupRef}
                className="flex items-center h-8 bg-[#16304a] border border-[#c4a265]/35 overflow-hidden divide-x divide-[#c4a265]/25 shrink-0"
              >
                <button
                  onClick={() => {
                    setOpenMenu(null);
                    onSave();
                  }}
                  title="Save (⌘S)"
                  className="h-full px-2 flex items-center gap-1.5 hover:bg-[#1e3f60] text-[#fffaf3] text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5 text-[#84b8a8] shrink-0" />
                  <span>Save</span>
                  {isDirty && (
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-[#c4a265] shrink-0"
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
                      ? "bg-[#c4a265] text-[#0c1f33]"
                      : "hover:bg-[#1e3f60] text-[#cfc4b3] hover:text-[#fffaf3]"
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
                className="h-8 px-2 flex items-center gap-1.5 bg-[#2f5d50] hover:bg-[#244a3f] border border-[#c4a265]/45 text-[#fffaf3] text-xs font-semibold leading-none whitespace-nowrap shrink-0 transition cursor-pointer"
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
            className={`h-8 px-2 flex items-center gap-1.5 border text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
              showEncompass
                ? "bg-[#c4a265] border-[#c4a265] text-[#0c1f33] font-semibold"
                : "bg-[#16304a] hover:bg-[#1e3f60] border-[#c4a265]/35 text-[#fffaf3]"
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                encompassConnected ? "bg-[#4aa387]" : "bg-[#8c8476]"
              }`}
            />
            <Building2 className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden lg:inline">Encompass</span>
          </button>

          {!hasDocument && (
            <button
              onClick={onToggleOutlook}
              title="Search Outlook Email Attachments & Pull PDFs (⌘⇧M)"
              className={`h-8 px-2.5 flex items-center gap-1.5 border text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
                showOutlook
                  ? "bg-[#c4a265] border-[#c4a265] text-[#0c1f33] font-semibold"
                  : "bg-[#16304a] hover:bg-[#1e3f60] border-[#c4a265]/35 text-[#fffaf3]"
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  outlookConnected ? "bg-[#4aa387]" : "bg-[#8c8476]"
                }`}
              />
              <Inbox className="w-3.5 h-3.5 shrink-0" />
              <span>Outlook</span>
            </button>
          )}

          {!hasDocument && onSendESign && (
            <button
              onClick={onSendESign}
              disabled={isSendingESign}
              title="Open DocuEgan E-Sign Studio (⌘⇧E)"
              className="h-8 px-2 flex items-center gap-1.5 bg-[#16304a] hover:bg-[#1e3f60] disabled:opacity-50 border border-[#c4a265]/45 text-[#fffaf3] text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer"
            >
              <FileSignature className="w-3.5 h-3.5 text-[#c4a265] shrink-0" />
              <span>E-Sign</span>
            </button>
          )}
        </div>

        {/* Center: Navigation, Zoom & Prominent Undo/Redo */}
        {hasDocument ? (
          <div className="flex flex-wrap items-center gap-1 min-w-0">
            <div
              className="hidden 2xl:block text-xs text-[#cfc4b3] truncate max-w-44 mr-1"
              title={documentName}
            >
              {documentName}
            </div>

            <form
              onSubmit={handlePageSubmit}
              className="h-8 px-2 flex items-center gap-1 bg-[#16304a] border border-[#c4a265]/35 whitespace-nowrap shrink-0"
            >
              <input
                type="text"
                value={pageInput}
                onChange={(e) => setPageInput(e.target.value)}
                onBlur={() => setPageInput(String(currentPage))}
                aria-label="Current page"
                className="w-8 h-5 text-center bg-[#081523] border border-[#c4a265]/40 text-xs font-medium text-[#fffaf3] leading-none focus:outline-none focus:border-[#c4a265]"
              />
              <span className="text-xs font-medium leading-none text-[#cfc4b3] whitespace-nowrap">
                / {totalPages}
              </span>
            </form>

            <div className="h-8 flex items-center bg-[#16304a] border border-[#c4a265]/45 overflow-hidden divide-x divide-[#c4a265]/30 shrink-0">
              <button
                onClick={onZoomOut}
                title="Zoom Out (⌘− or Pinch In)"
                aria-label="Zoom Out"
                className="h-full px-2 flex items-center justify-center hover:bg-[#1e3f60] text-[#c4a265] hover:text-[#fffaf3] shrink-0 transition cursor-pointer"
              >
                <ZoomOut className="w-3.5 h-3.5 shrink-0" />
              </button>
              <button
                onClick={onFitWidth}
                title="Fit Width — Single Page Continuous Scroll (⌘9)"
                className={`h-full px-2 flex items-center justify-center text-xs font-semibold leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
                  zoomMode === "fit-width"
                    ? "bg-[#c4a265] text-[#0c1f33]"
                    : "text-[#fffaf3] hover:bg-[#1e3f60]"
                }`}
              >
                {zoomMode === "fit-width" ? `Fit · ${Math.round(zoomPercent)}%` : `${Math.round(zoomPercent)}%`}
              </button>
              <button
                onClick={onZoomIn}
                title="Zoom In (⌘+ or Pinch Out)"
                aria-label="Zoom In"
                className="h-full px-2 flex items-center justify-center hover:bg-[#1e3f60] text-[#c4a265] hover:text-[#fffaf3] shrink-0 transition cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5 shrink-0" />
              </button>
            </div>

            <div className="h-8 flex items-center border border-[#c4a265] overflow-hidden divide-x divide-[#c4a265]/35 shrink-0">
              <button
                onClick={onUndo}
                disabled={!canUndo}
                title="Undo last action (⌘Z)"
                className="undo-prominent-btn h-full px-2.5 flex items-center gap-1.5 text-xs leading-none whitespace-nowrap shrink-0 transition cursor-pointer disabled:pointer-events-none"
              >
                <Undo2 className="w-3.5 h-3.5 shrink-0" />
                <span>Undo</span>
                {undoCount > 0 && (
                  <span className="px-1.5 py-0.5 text-[10px] font-mono font-bold leading-none bg-[#0c1f33] text-[#fffaf3]">
                    {undoCount}
                  </span>
                )}
              </button>
              <button
                onClick={onRedo}
                disabled={!canRedo}
                title="Redo (⌘⇧Z)"
                aria-label="Redo"
                className="h-full px-2 flex items-center justify-center bg-[#16304a] hover:bg-[#1e3f60] text-[#fffaf3] disabled:opacity-35 disabled:pointer-events-none shrink-0 transition cursor-pointer"
              >
                <Redo2 className="w-3.5 h-3.5 shrink-0" />
              </button>
            </div>
          </div>
        ) : (
          <div className="font-egan-display text-xs font-medium leading-none text-[#cfc4b3] tracking-wide whitespace-nowrap truncate">
            Egan PDF &mdash; Single-Page Continuous Viewer &amp; Document Editor
          </div>
        )}

        {/* Right: Pages / Grid, Markup, E-Sign, Tools Menu */}
        {hasDocument ? (
          <div className="flex flex-wrap items-center gap-1 min-w-0">
            <div className="h-8 flex items-center bg-[#16304a] border border-[#c4a265]/35 overflow-hidden divide-x divide-[#c4a265]/25 shrink-0">
              <button
                onClick={onToggleThumbnails}
                title="Toggle Page Thumbnails (⌘B)"
                className={`h-full px-2 flex items-center gap-1.5 text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
                  showThumbnails && !showPageGrid
                    ? "bg-[#c4a265] text-[#0c1f33] font-semibold"
                    : "text-[#fffaf3] hover:bg-[#1e3f60]"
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
                    ? "bg-[#c4a265] text-[#0c1f33] font-semibold"
                    : "text-[#fffaf3] hover:bg-[#1e3f60]"
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
                <span>Grid</span>
              </button>
            </div>

            <button
              onClick={onToggleAnnotateBar}
              title="Show / Hide Markup Bar (Highlight, Shapes, Text, Sign, Redact)"
              className={`h-8 px-2 flex items-center gap-1 border text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
                showAnnotateBar
                  ? "bg-[#c4a265]/25 text-[#f3dfb8] border-[#c4a265]"
                  : "bg-[#16304a] hover:bg-[#1e3f60] border-[#c4a265]/35 text-[#fffaf3]"
              }`}
            >
              <PenTool className="w-3.5 h-3.5 text-[#c4a265] shrink-0" />
              <span>Markup</span>
            </button>

            {onSendESign && (
              <button
                onClick={onSendESign}
                disabled={isSendingESign}
                title="Send Current PDF for E-Sign in DocuEgan Studio (⌘⇧E)"
                className="h-8 px-2 flex items-center gap-1 bg-[#2f5d50] hover:bg-[#244a3f] disabled:opacity-50 border border-[#c4a265]/55 text-[#fffaf3] text-xs font-semibold leading-none whitespace-nowrap shrink-0 transition cursor-pointer"
              >
                <FileSignature className="w-3.5 h-3.5 text-[#f3dfb8] shrink-0" />
                <span>{isSendingESign ? "Opening…" : "E-Sign"}</span>
              </button>
            )}

            <button
              ref={toolsButtonRef}
              onClick={() => toggleAnchoredMenu("tools", toolsButtonRef.current, 256)}
              aria-expanded={openMenu === "tools"}
              title="Assemble, Clean Up Scans, Compress PDF"
              className={`h-8 px-2 flex items-center gap-1.5 border text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
                openMenu === "tools"
                  ? "bg-[#c4a265] border-[#c4a265] text-[#0c1f33] font-semibold"
                  : "bg-[#16304a] hover:bg-[#1e3f60] border-[#c4a265]/35 text-[#fffaf3]"
              }`}
            >
              <Wrench className={`w-3.5 h-3.5 shrink-0 ${openMenu === "tools" ? "text-[#0c1f33]" : "text-[#c4a265]"}`} />
              <span>Tools</span>
              <ChevronDown className="w-3.5 h-3.5 shrink-0" />
            </button>

            <button
              onClick={() => {
                setOpenMenu(null);
                onPrint();
              }}
              disabled={isPrinting}
              title="Print PDF (⌘P)"
              aria-label="Print PDF"
              className="h-8 px-2 flex items-center gap-1.5 bg-[#16304a] hover:bg-[#1e3f60] disabled:opacity-50 border border-[#c4a265]/35 text-[#fffaf3] text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer disabled:cursor-wait"
            >
              <Printer className="w-3.5 h-3.5 text-[#c4a265] shrink-0" />
              <span className="hidden xl:inline">{isPrinting ? "Printing…" : "Print"}</span>
            </button>

            <div className="h-8 flex items-center bg-[#16304a] border border-[#c4a265]/35 overflow-hidden divide-x divide-[#c4a265]/25 shrink-0">
              <button
                onClick={onEmail}
                title="Draft Email with Final PDF Attached"
                className="h-full px-2 flex items-center gap-1.5 hover:bg-[#1e3f60] text-[#fffaf3] text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer"
              >
                <Mail className="w-3.5 h-3.5 text-[#c4a265] shrink-0" />
                <span>Email</span>
              </button>
              <button
                onClick={onToggleOutlook}
                title="Search Outlook Email Attachments (⌘⇧M)"
                aria-label="Outlook Inbox Attachments"
                className={`h-full px-2 flex items-center gap-1 transition cursor-pointer ${
                  showOutlook
                    ? "bg-[#c4a265] text-[#0c1f33]"
                    : "hover:bg-[#1e3f60] text-[#fffaf3]"
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    outlookConnected ? "bg-[#4aa387]" : "bg-[#8c8476]"
                  }`}
                />
                <Inbox className="w-3.5 h-3.5 shrink-0" />
              </button>
            </div>

            {onOpenSafetyModal && (
              <button
                onClick={onOpenSafetyModal}
                title="PDF Safety Shield &amp; Trusted Senders"
                aria-label="PDF Safety Shield"
                className={`h-8 px-2 flex items-center gap-1 border text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
                  safetyState === "high"
                    ? "bg-[#8f3d32] border-[#c4a265] text-[#fffaf3]"
                    : safetyState === "caution"
                      ? "bg-[#a67c3d] border-[#c4a265] text-[#fffaf3]"
                      : safetyState === "off"
                        ? "bg-[#16304a] border-[#8c8476]/50 text-[#cfc4b3]"
                        : "bg-[#16304a] hover:bg-[#1e3f60] border-[#c4a265]/35 text-[#fffaf3]"
                }`}
              >
                {safetyState === "high" || safetyState === "caution" ? (
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                ) : safetyState === "off" ? (
                  <Shield className="w-3.5 h-3.5 text-[#8c8476] shrink-0" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5 text-[#4aa387] shrink-0" />
                )}
                <span className="hidden 2xl:inline">
                  {safetyState === "high"
                    ? "Risk"
                    : safetyState === "caution"
                      ? "Caution"
                      : safetyState === "disarmed"
                        ? "Disarmed"
                        : safetyState === "trusted"
                          ? "Trusted"
                          : safetyState === "off"
                            ? "Shield Off"
                            : "Safe"}
                </span>
              </button>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            {onOpenSafetyModal && (
              <button
                onClick={onOpenSafetyModal}
                title="PDF Safety Shield &amp; Trusted Senders"
                aria-label="PDF Safety Shield"
                className="h-8 px-2 flex items-center gap-1.5 bg-[#16304a] hover:bg-[#1e3f60] border border-[#c4a265]/35 text-[#fffaf3] text-xs font-medium leading-none whitespace-nowrap shrink-0 transition cursor-pointer"
              >
                {safetyState === "off" ? (
                  <Shield className="w-3.5 h-3.5 text-[#8c8476]" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5 text-[#4aa387]" />
                )}
                <span>Shield</span>
              </button>
            )}
          </div>
        )}
      </header>

      {/* Open Recent Dropdown */}
      {openMenu === "recents" && menuPos && (
        <div
          ref={popoverRef}
          style={{ top: menuPos.top, left: menuPos.left }}
          className="fixed z-50 w-80 border border-[#cfc4b3] bg-[#fffaf3] text-[#1c1915] shadow-2xl overflow-hidden"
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
          className="fixed z-50 w-56 border border-[#cfc4b3] bg-[#fffaf3] text-[#1c1915] p-1.5 shadow-2xl space-y-0.5 text-xs"
        >
          <button
            onClick={() => {
              setOpenMenu(null);
              onSaveAs();
            }}
            className="w-full px-3 py-2 hover:bg-[#ede6d9] flex items-center justify-between text-[#1c1915] cursor-pointer"
          >
            <span>Save As…</span>
            <span className="text-[10px] text-[#6b6459]">⌘⇧S</span>
          </button>
          <button
            onClick={() => {
              setOpenMenu(null);
              onSavePages();
            }}
            className="w-full px-3 py-2 hover:bg-[#ede6d9] flex items-center justify-between text-[#0c1f33] font-semibold cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <FileOutput className="w-3.5 h-3.5 text-[#2f5d50]" />
              <span>Save Pages as New PDF…</span>
            </span>
            <span className="text-[10px] text-[#6b6459]">⌘⇧X</span>
          </button>
          <button
            onClick={() => {
              setOpenMenu(null);
              onOpenSaveEncompass();
            }}
            className="w-full px-3 py-2 hover:bg-[#ede6d9] flex items-center justify-between text-[#2f5d50] font-semibold cursor-pointer"
          >
            <span>Save to eFolder…</span>
            <span className="text-[10px] text-[#6b6459]">⌘⌥S</span>
          </button>
          <div className="my-1 border-t border-[#d9d0c2]" />
          <button
            onClick={() => {
              setOpenMenu(null);
              onPrint();
            }}
            disabled={isPrinting}
            className="w-full px-3 py-2 hover:bg-[#ede6d9] disabled:opacity-50 flex items-center justify-between text-[#1c1915] cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <Printer className="w-3.5 h-3.5 text-[#0c1f33]" />
              <span>{isPrinting ? "Preparing Print…" : "Print…"}</span>
            </span>
            <span className="text-[10px] text-[#6b6459]">⌘P</span>
          </button>
          <button
            onClick={() => {
              setOpenMenu(null);
              onEmail();
            }}
            className="w-full px-3 py-2 hover:bg-[#ede6d9] flex items-center gap-2 text-[#1c1915] cursor-pointer"
          >
            <Mail className="w-3.5 h-3.5 text-[#85602e]" />
            <span>Email PDF…</span>
          </button>
          {onSendESign && (
            <button
              onClick={() => {
                setOpenMenu(null);
                onSendESign();
              }}
              className="w-full px-3 py-2 hover:bg-[#ede6d9] flex items-center justify-between text-[#2f5d50] font-semibold cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <FileSignature className="w-3.5 h-3.5 text-[#2f5d50]" />
                <span>Send for E-Sign…</span>
              </span>
              <span className="text-[10px] text-[#6b6459]">⌘⇧E</span>
            </button>
          )}
        </div>
      )}

      {/* Tools Dropdown */}
      {openMenu === "tools" && menuPos && (
        <div
          ref={popoverRef}
          style={{ top: menuPos.top, left: menuPos.left }}
          className="fixed z-50 w-64 border border-[#cfc4b3] bg-[#fffaf3] text-[#1c1915] p-1.5 shadow-2xl space-y-0.5 text-xs"
        >
          <button
            onClick={() => {
              setOpenMenu(null);
              onSavePages();
            }}
            className="w-full px-3 py-2 hover:bg-[#ede6d9] flex items-start gap-2.5 text-left cursor-pointer"
          >
            <FileOutput className="w-4 h-4 text-[#2f5d50] mt-0.5 shrink-0" />
            <div>
              <div className="font-semibold text-[#1c1915]">Save Pages as New PDF…</div>
              <div className="text-[11px] text-[#6b6459]">Extract custom pages like 2–6 directly</div>
            </div>
          </button>

          <button
            onClick={() => {
              setOpenMenu(null);
              onOpenAssemble();
            }}
            className="w-full px-3 py-2 hover:bg-[#ede6d9] flex items-start gap-2.5 text-left cursor-pointer"
          >
            <Layers className="w-4 h-4 text-[#0c1f33] mt-0.5 shrink-0" />
            <div>
              <div className="font-semibold text-[#1c1915]">Assemble From 2nd PDF</div>
              <div className="text-[11px] text-[#6b6459]">Side-by-side page picker &amp; merge</div>
            </div>
          </button>

          <button
            onClick={() => {
              setOpenMenu(null);
              onOpenScanCleanup();
            }}
            className="w-full px-3 py-2 hover:bg-[#ede6d9] flex items-start gap-2.5 text-left cursor-pointer"
          >
            <Sparkles className="w-4 h-4 text-[#a67c3d] mt-0.5 shrink-0" />
            <div>
              <div className="font-semibold text-[#1c1915]">Clean Up Scans</div>
              <div className="text-[11px] text-[#6b6459]">Remove blanks &amp; brighten pages</div>
            </div>
          </button>

          <button
            onClick={() => {
              setOpenMenu(null);
              onOpenCompress();
            }}
            className="w-full px-3 py-2 hover:bg-[#ede6d9] flex items-start gap-2.5 text-left cursor-pointer"
          >
            <Minimize2 className="w-4 h-4 text-[#2f5d50] mt-0.5 shrink-0" />
            <div>
              <div className="font-semibold text-[#1c1915]">Compress PDF</div>
              <div className="text-[11px] text-[#6b6459]">Shrink file under portal MB limit</div>
            </div>
          </button>

          <div className="my-1 border-t border-[#d9d0c2]" />

          <button
            onClick={() => {
              setOpenMenu(null);
              onEmail();
            }}
            className="w-full px-3 py-2 hover:bg-[#ede6d9] flex items-center gap-2.5 text-left cursor-pointer"
          >
            <Mail className="w-4 h-4 text-[#85602e] shrink-0" />
            <div className="font-semibold text-[#1c1915]">Email PDF…</div>
          </button>

          {onSendESign && (
            <button
              onClick={() => {
                setOpenMenu(null);
                onSendESign();
              }}
              className="w-full px-3 py-2 hover:bg-[#ede6d9] flex items-start gap-2.5 text-left cursor-pointer"
            >
              <FileSignature className="w-4 h-4 text-[#2f5d50] mt-0.5 shrink-0" />
              <div>
                <div className="font-semibold text-[#1c1915]">DocuEgan E-Sign Studio…</div>
                <div className="text-[11px] text-[#6b6459]">Send for borrower e-signatures (⌘⇧E)</div>
              </div>
            </button>
          )}

          {onOpenSafetyModal && (
            <button
              onClick={() => {
                setOpenMenu(null);
                onOpenSafetyModal();
              }}
              className="w-full px-3 py-2 hover:bg-[#ede6d9] flex items-start gap-2.5 text-left cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4 text-[#2f5d50] mt-0.5 shrink-0" />
              <div>
                <div className="font-semibold text-[#1c1915]">PDF Safety Shield…</div>
                <div className="text-[11px] text-[#6b6459]">Verification mode &amp; trusted senders</div>
              </div>
            </button>
          )}
        </div>
      )}
    </>
  );
};
