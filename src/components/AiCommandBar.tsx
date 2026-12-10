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
  const feedEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      window.setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: "smooth" });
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
      className={`fixed bottom-4 z-40 rounded-2xl border border-slate-700/90 bg-slate-900/95 backdrop-blur-md shadow-2xl shadow-black/80 overflow-hidden transition-all ${
        sidebarOpen
          ? "left-[240px] w-[min(430px,calc(100vw-256px))]"
          : "left-4 w-[min(460px,calc(100vw-32px))]"
      }`}
    >
      {/* Header strip */}
      <div className="px-3.5 py-2 bg-slate-950/75 border-b border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Sparkles className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span className="text-xs font-semibold text-slate-100 truncate">Egan AI</span>
          <span className="text-[10px] text-slate-400 hidden sm:inline">⌘K</span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onOpenSettings}
            title="Smart AI Settings & API Key"
            className="h-6 px-2 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-medium text-slate-200 inline-flex items-center gap-1 cursor-pointer"
          >
            <Settings className="w-3 h-3" />
            <span>Settings</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close (Esc)"
            className="h-6 w-6 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 flex items-center justify-center cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Results / Conversation Feed (expands upward above input bar) */}
      {entries.length > 0 && (
        <div className="p-3 max-h-60 overflow-y-auto space-y-2 border-b border-slate-800">
          {entries.map((entry) => (
            <div
              key={entry.id}
              className={`rounded-xl px-3 py-2 text-xs ${
                entry.role === "user"
                  ? "bg-slate-800/80 text-slate-200 ml-6"
                  : entry.isError
                    ? "bg-rose-950/60 border border-rose-500/35 text-rose-200 mr-2"
                    : "bg-slate-950/80 border border-slate-800 text-slate-100 mr-2"
              }`}
            >
              {entry.text && <div className="whitespace-pre-wrap leading-relaxed">{entry.text}</div>}

              {entry.actionBadges && entry.actionBadges.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {entry.actionBadges.map((badge, i) => (
                    <span
                      key={i}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-[11px] text-emerald-300"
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
                      className="flex items-center justify-between gap-2 p-2 rounded-lg bg-slate-900 border border-slate-800"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-slate-100 truncate">{file.name}</div>
                        <div className="text-[10px] text-slate-400 truncate" title={file.path}>
                          {file.folder} — {file.reason}
                        </div>
                      </div>
                      <button
                        onClick={() => onOpenLocalFile(file.path)}
                        className="px-2.5 py-1 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        <FolderOpen className="w-3 h-3" />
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
                      className="flex items-center justify-between gap-2 p-2 rounded-lg bg-slate-900 border border-slate-800"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-slate-100 truncate flex items-center gap-1">
                          <Inbox className="w-3 h-3 text-sky-400 shrink-0" />
                          <span className="truncate">{att.name}</span>
                        </div>
                        <div className="text-[10px] text-slate-400 truncate" title={att.subject}>
                          {att.fromName} · {att.receivedDateTime.slice(0, 10)} · {att.subject}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={() => onOpenOutlookAttachment(att, false)}
                          className="px-2 py-1 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                        >
                          <FolderOpen className="w-3 h-3" />
                          <span>Open</span>
                        </button>
                        {hasDocument && (
                          <button
                            onClick={() => onOpenOutlookAttachment(att, true)}
                            className="px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                          >
                            <FilePlus2 className="w-3 h-3 text-emerald-400" />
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
          <div ref={feedEndRef} />
        </div>
      )}

      {/* Live Voice Status Strip */}
      {isLiveActive && (
        <div className="px-3.5 py-2 bg-rose-950/40 border-b border-rose-500/30 space-y-1">
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-2 text-rose-200 font-medium">
              <span className="w-2 h-2 rounded-full bg-rose-400 animate-ping" />
              <span>
                {liveStatus === "connecting"
                  ? "Connecting Live Voice…"
                  : "Listening… speak naturally"}
              </span>
            </div>
            <button
              onClick={onToggleLiveVoice}
              className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-medium cursor-pointer"
            >
              Stop Mic
            </button>
          </div>
          {liveInputCaption && (
            <div className="text-[11px] text-slate-300">
              <span className="text-slate-400 font-medium">You:</span> {liveInputCaption}
            </div>
          )}
          {liveOutputCaption && (
            <div className="text-[11px] text-sky-200">
              <span className="text-sky-400 font-medium">AI:</span> {liveOutputCaption}
            </div>
          )}
        </div>
      )}

      {/* Setup Banner when not configured */}
      {!configured && (
        <div className="px-3.5 py-2 bg-amber-950/55 border-b border-amber-500/30 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] text-amber-200 min-w-0">
            <KeyRound className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="truncate">Paste your Gemini key once to activate AI.</span>
          </div>
          <button
            onClick={onOpenSettings}
            className="px-2.5 py-1 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            Paste Key
          </button>
        </div>
      )}

      {/* Quick Action Chips */}
      <div className="px-3 py-1.5 bg-slate-950/50 border-b border-slate-800/80 flex flex-wrap items-center gap-1">
        <button
          onClick={onQuickAudit}
          disabled={!hasDocument || running}
          className="px-2 py-0.5 rounded-full bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700/80 text-[11px] font-medium text-slate-200 inline-flex items-center gap-1 cursor-pointer"
        >
          <ShieldCheck className="w-3 h-3 text-emerald-400" />
          <span>Audit Signatures</span>
        </button>
        <button
          onClick={() => {
            setInput("Search my email for ");
            inputRef.current?.focus();
          }}
          className="px-2 py-0.5 rounded-full bg-slate-800 hover:bg-slate-700 border border-slate-700/80 text-[11px] font-medium text-slate-200 inline-flex items-center gap-1 cursor-pointer"
        >
          <Inbox className="w-3 h-3 text-sky-400" />
          <span>Find Email</span>
        </button>
        <button
          onClick={() => {
            setInput("Find file: ");
            inputRef.current?.focus();
          }}
          className="px-2 py-0.5 rounded-full bg-slate-800 hover:bg-slate-700 border border-slate-700/80 text-[11px] font-medium text-slate-200 inline-flex items-center gap-1 cursor-pointer"
        >
          <FileSearch className="w-3 h-3 text-sky-400" />
          <span>Find File</span>
        </button>
        <button
          onClick={onOpenEmailDraft}
          disabled={!hasDocument}
          className="px-2 py-0.5 rounded-full bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700/80 text-[11px] font-medium text-slate-200 inline-flex items-center gap-1 cursor-pointer"
        >
          <Mail className="w-3 h-3 text-sky-400" />
          <span>Draft Email</span>
        </button>
        <button
          onClick={onOpenScanCleanup}
          disabled={!hasDocument}
          className="px-2 py-0.5 rounded-full bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700/80 text-[11px] font-medium text-slate-200 cursor-pointer"
        >
          Clean Up
        </button>
        <button
          onClick={onOpenCompress}
          disabled={!hasDocument}
          className="px-2 py-0.5 rounded-full bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700/80 text-[11px] font-medium text-slate-200 cursor-pointer"
        >
          Compress
        </button>
      </div>

      {/* Bottom Command Input Row */}
      <form onSubmit={handleSubmit} className="px-3 py-2 flex items-center gap-1.5">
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
          className="flex-1 min-w-0 bg-slate-950 border border-slate-700/80 rounded-lg h-8 px-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
        />

        {running && <Loader2 className="w-4 h-4 text-sky-400 animate-spin shrink-0" />}

        <button
          type="submit"
          disabled={!input.trim() || running}
          title="Send command"
          className="h-8 px-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white text-xs font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer"
        >
          <Send className="w-3 h-3" />
          <span>Ask</span>
        </button>

        <button
          type="button"
          onClick={onToggleLiveVoice}
          title={isLiveActive ? "Stop Live Gemini Voice" : "Talk with Live Gemini Voice"}
          className={`h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 shrink-0 transition cursor-pointer ${
            isLiveActive
              ? "bg-rose-600 hover:bg-rose-500 text-white animate-pulse"
              : "bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200"
          }`}
        >
          {isLiveActive ? (
            <MicOff className="w-3.5 h-3.5" />
          ) : (
            <Mic className="w-3.5 h-3.5 text-sky-400" />
          )}
          <span>{isLiveActive ? "Stop" : "Mic"}</span>
        </button>
      </form>
    </div>
  );
};
