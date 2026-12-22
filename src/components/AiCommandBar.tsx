import React, { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  FilePlus2,
  FileSearch,
  FolderOpen,
  Inbox,
  KeyRound,
  Loader2,
  Mail,
  Mic,
  MicOff,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import type { AiLocalFileMatch, OutlookAttachmentItem } from "../../electron/types";

export interface AiBarFeedEntry {
  id: string;
  role: "user" | "assistant";
  text: string;
  actionBadges?: string[];
  localFiles?: AiLocalFileMatch[];
  outlookAttachments?: OutlookAttachmentItem[];
  isError?: boolean;
}

interface AiCommandBarProps {
  open: boolean;
  configured: boolean;
  hasDocument: boolean;
  sidebarOpen?: boolean;
  running: boolean;
  liveStatus: "idle" | "connecting" | "connected" | "error";
  liveInputCaption: string;
  liveOutputCaption: string;
  entries: AiBarFeedEntry[];
  onSubmitPrompt: (prompt: string) => void;
  onQuickAudit: () => void;
  onOpenScanCleanup: () => void;
  onOpenCompress: () => void;
  onOpenEmailDraft: () => void;
  onOpenLocalFile: (filePath: string) => void;
  onOpenOutlookAttachment: (item: OutlookAttachmentItem, insertIntoCurrent: boolean) => void;
  onToggleLiveVoice: () => void;
  onOpenSettings: () => void;
  onClose: () => void;
}

export const AiCommandBar: React.FC<AiCommandBarProps> = ({
  open,
  configured,
  hasDocument,
  sidebarOpen = false,
  running,
  liveStatus,
  liveInputCaption,
  liveOutputCaption,
  entries,
  onSubmitPrompt,
  onQuickAudit,
  onOpenScanCleanup,
  onOpenCompress,
  onOpenEmailDraft,
  onOpenLocalFile,
  onOpenOutlookAttachment,
  onToggleLiveVoice,
  onOpenSettings,
  onClose,
}) => {
  const [input, setInput] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const feedListRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      window.setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  useEffect(() => {
    const feed = feedListRef.current;
    if (feed) {
      feed.scrollTo({ top: feed.scrollHeight, behavior: "smooth" });
    }
  }, [entries, liveInputCaption, liveOutputCaption]);

  if (!open) return null;

  const isLiveActive = liveStatus === "connecting" || liveStatus === "connected";

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || running) return;
    setInput("");
    onSubmitPrompt(trimmed);
  };

  return (
    <div
      className={`fixed bottom-4 z-40 border-2 border-[#c4a265] bg-[#fffaf3] text-[#1c1915] shadow-2xl overflow-hidden transition-all ${
        sidebarOpen
          ? "left-[240px] w-[min(430px,calc(100vw-256px))]"
          : "left-4 w-[min(460px,calc(100vw-32px))]"
      }`}
    >
      {/* Header strip */}
      <div className="px-3.5 py-2 bg-[#0c1f33] border-b border-[#c4a265]/40 flex items-center justify-between gap-2 text-[#fffaf3]">
        <div className="flex items-center gap-1.5 min-w-0">
          <Sparkles className="w-3.5 h-3.5 text-[#c4a265] shrink-0" />
          <span className="font-egan-display text-xs font-semibold truncate">Egan AI</span>
          <span className="text-[10px] text-[#cfc4b3] hidden sm:inline">⌘K</span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onOpenSettings}
            title="Smart AI Settings & API Key"
            className="h-6 px-2 bg-[#16304a] hover:bg-[#1e3f60] border border-[#c4a265]/35 text-[11px] font-medium text-[#fffaf3] inline-flex items-center gap-1 cursor-pointer"
          >
            <Settings className="w-3 h-3 text-[#c4a265]" />
            <span>Settings</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close (Esc)"
            className="h-6 w-6 text-[#cfc4b3] hover:text-[#fffaf3] hover:bg-[#16304a] flex items-center justify-center cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Results / Conversation Feed (expands upward above input bar) */}
      {entries.length > 0 && (
        <div
          ref={feedListRef}
          className="p-3 max-h-60 overflow-y-auto space-y-2 border-b border-[#cfc4b3] bg-[#f6f1e8]"
        >
          {entries.map((entry) => (
            <div
              key={entry.id}
              className={`px-3 py-2 text-xs border ${
                entry.role === "user"
                  ? "bg-[#ede6d9] border-[#cfc4b3] text-[#1c1915] ml-6"
                  : entry.isError
                    ? "bg-[#8f3d32]/10 border-[#8f3d32]/40 text-[#8f3d32] mr-2"
                    : "bg-[#fffaf3] border-[#cfc4b3] text-[#1c1915] mr-2"
              }`}
            >
              {entry.text && <div className="whitespace-pre-wrap leading-relaxed">{entry.text}</div>}

              {entry.actionBadges && entry.actionBadges.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {entry.actionBadges.map((badge, i) => (
                    <span
                      key={i}
                      className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#2f5d50]/10 border border-[#2f5d50]/35 text-[11px] font-medium text-[#2f5d50]"
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      <span>{badge}</span>
                    </span>
                  ))}
                </div>
              )}

              {entry.localFiles && entry.localFiles.length > 0 && (
                <div className="mt-2 space-y-1.5">
                  {entry.localFiles.map((file) => (
                    <div
                      key={file.path}
                      className="flex items-center justify-between gap-2 p-2 bg-[#f6f1e8] border border-[#cfc4b3]"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-[#1c1915] truncate">{file.name}</div>
                        <div className="text-[10px] text-[#6b6459] truncate" title={file.path}>
                          {file.folder} &mdash; {file.reason}
                        </div>
                      </div>
                      <button
                        onClick={() => onOpenLocalFile(file.path)}
                        className="px-2.5 py-1 bg-[#0c1f33] hover:bg-[#16304a] text-[#fffaf3] text-[11px] font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        <FolderOpen className="w-3 h-3 text-[#c4a265]" />
                        <span>Open</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {entry.outlookAttachments && entry.outlookAttachments.length > 0 && (
                <div className="mt-2 space-y-1.5">
                  {entry.outlookAttachments.map((att) => (
                    <div
                      key={`${att.messageId}-${att.attachmentId}`}
                      className="flex items-center justify-between gap-2 p-2 bg-[#f6f1e8] border border-[#cfc4b3]"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-[#1c1915] truncate flex items-center gap-1">
                          <Inbox className="w-3 h-3 text-[#85602e] shrink-0" />
                          <span className="truncate">{att.name}</span>
                        </div>
                        <div className="text-[10px] text-[#6b6459] truncate" title={att.subject}>
                          {att.fromName} · {att.receivedDateTime.slice(0, 10)} · {att.subject}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={() => onOpenOutlookAttachment(att, false)}
                          className="px-2 py-1 bg-[#0c1f33] hover:bg-[#16304a] text-[#fffaf3] text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                        >
                          <FolderOpen className="w-3 h-3 text-[#c4a265]" />
                          <span>Open</span>
                        </button>
                        {hasDocument && (
                          <button
                            onClick={() => onOpenOutlookAttachment(att, true)}
                            className="px-2 py-1 bg-[#fffaf3] hover:bg-[#ede6d9] border border-[#cfc4b3] text-[#1c1915] text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                          >
                            <FilePlus2 className="w-3 h-3 text-[#2f5d50]" />
                            <span>+Insert</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Live Voice Status Strip */}
      {isLiveActive && (
        <div className="px-3.5 py-2 bg-[#8f3d32]/10 border-b border-[#8f3d32]/35 space-y-1">
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-2 text-[#8f3d32] font-semibold">
              <span className="w-2 h-2 rounded-full bg-[#8f3d32] animate-ping" />
              <span>
                {liveStatus === "connecting"
                  ? "Connecting Live Voice…"
                  : "Listening… speak naturally"}
              </span>
            </div>
            <button
              onClick={onToggleLiveVoice}
              className="px-2 py-0.5 bg-[#8f3d32] hover:bg-[#742f26] text-[#fffaf3] text-[11px] font-medium cursor-pointer"
            >
              Stop Mic
            </button>
          </div>
          {liveInputCaption && (
            <div className="text-[11px] text-[#1c1915]">
              <span className="text-[#6b6459] font-semibold">You:</span> {liveInputCaption}
            </div>
          )}
          {liveOutputCaption && (
            <div className="text-[11px] text-[#0c1f33]">
              <span className="text-[#85602e] font-semibold">AI:</span> {liveOutputCaption}
            </div>
          )}
        </div>
      )}

      {/* Setup Banner when not configured */}
      {!configured && (
        <div className="px-3.5 py-2 bg-[#efe4ce] border-b border-[#c4a265] flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] text-[#1c1915] min-w-0">
            <KeyRound className="w-3.5 h-3.5 text-[#85602e] shrink-0" />
            <span className="truncate">Paste your Gemini key once to activate AI.</span>
          </div>
          <button
            onClick={onOpenSettings}
            className="px-2.5 py-1 bg-[#c4a265] hover:bg-[#d1b277] text-[#0c1f33] text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer"
          >
            Paste Key
          </button>
        </div>
      )}

      {/* Quick Action Chips */}
      <div className="px-3 py-1.5 bg-[#ede6d9] border-b border-[#cfc4b3] flex flex-wrap items-center gap-1">
        <button
          onClick={onQuickAudit}
          disabled={!hasDocument || running}
          className="px-2 py-0.5 bg-[#fffaf3] hover:bg-[#f6f1e8] disabled:opacity-40 border border-[#cfc4b3] text-[11px] font-medium text-[#1c1915] inline-flex items-center gap-1 cursor-pointer"
        >
          <ShieldCheck className="w-3 h-3 text-[#2f5d50]" />
          <span>Audit Signatures</span>
        </button>
        <button
          onClick={() => {
            setInput("Search my email for ");
            inputRef.current?.focus();
          }}
          className="px-2 py-0.5 bg-[#fffaf3] hover:bg-[#f6f1e8] border border-[#cfc4b3] text-[11px] font-medium text-[#1c1915] inline-flex items-center gap-1 cursor-pointer"
        >
          <Inbox className="w-3 h-3 text-[#85602e]" />
          <span>Find Email</span>
        </button>
        <button
          onClick={() => {
            setInput("Find file: ");
            inputRef.current?.focus();
          }}
          className="px-2 py-0.5 bg-[#fffaf3] hover:bg-[#f6f1e8] border border-[#cfc4b3] text-[11px] font-medium text-[#1c1915] inline-flex items-center gap-1 cursor-pointer"
        >
          <FileSearch className="w-3 h-3 text-[#85602e]" />
          <span>Find File</span>
        </button>
        <button
          onClick={onOpenEmailDraft}
          disabled={!hasDocument}
          className="px-2 py-0.5 bg-[#fffaf3] hover:bg-[#f6f1e8] disabled:opacity-40 border border-[#cfc4b3] text-[11px] font-medium text-[#1c1915] inline-flex items-center gap-1 cursor-pointer"
        >
          <Mail className="w-3 h-3 text-[#0c1f33]" />
          <span>Draft Email</span>
        </button>
        <button
          onClick={onOpenScanCleanup}
          disabled={!hasDocument}
          className="px-2 py-0.5 bg-[#fffaf3] hover:bg-[#f6f1e8] disabled:opacity-40 border border-[#cfc4b3] text-[11px] font-medium text-[#1c1915] cursor-pointer"
        >
          Clean Up
        </button>
        <button
          onClick={onOpenCompress}
          disabled={!hasDocument}
          className="px-2 py-0.5 bg-[#fffaf3] hover:bg-[#f6f1e8] disabled:opacity-40 border border-[#cfc4b3] text-[11px] font-medium text-[#1c1915] cursor-pointer"
        >
          Compress
        </button>
      </div>

      {/* Bottom Command Input Row */}
      <form onSubmit={handleSubmit} className="px-3 py-2 flex items-center gap-1.5 bg-[#fffaf3]">
        <input
          ref={inputRef}
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && !isLiveActive) {
              onClose();
            }
          }}
          placeholder={
            configured
              ? "Ask Egan AI… e.g. 'Move pg 19 to 32' or 'Find Smith paystub'"
              : "Click Paste Key above to set up Gemini AI"
          }
          className="flex-1 min-w-0 bg-[#f6f1e8] border border-[#cfc4b3] h-8 px-2.5 text-xs text-[#1c1915] placeholder:text-[#6b6459] focus:outline-none focus:border-[#0c1f33]"
        />

        {running && <Loader2 className="w-4 h-4 text-[#a67c3d] animate-spin shrink-0" />}

        <button
          type="submit"
          disabled={!input.trim() || running}
          title="Send command"
          className="h-8 px-2.5 bg-[#0c1f33] hover:bg-[#16304a] disabled:opacity-40 text-[#fffaf3] text-xs font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer"
        >
          <Send className="w-3 h-3 text-[#c4a265]" />
          <span>Ask</span>
        </button>

        <button
          type="button"
          onClick={onToggleLiveVoice}
          title={isLiveActive ? "Stop Live Gemini Voice" : "Talk with Live Gemini Voice"}
          className={`h-8 px-2.5 text-xs font-medium inline-flex items-center gap-1 shrink-0 transition cursor-pointer border ${
            isLiveActive
              ? "bg-[#8f3d32] hover:bg-[#742f26] border-[#8f3d32] text-[#fffaf3] animate-pulse"
              : "bg-[#ede6d9] hover:bg-[#dfd6c7] border-[#cfc4b3] text-[#1c1915]"
          }`}
        >
          {isLiveActive ? (
            <MicOff className="w-3.5 h-3.5" />
          ) : (
            <Mic className="w-3.5 h-3.5 text-[#85602e]" />
          )}
          <span>{isLiveActive ? "Stop" : "Mic"}</span>
        </button>
      </form>
    </div>
  );
};
