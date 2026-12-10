import React, { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  FileSearch,
  FolderOpen,
  KeyRound,
  Loader2,
  Mic,
  MicOff,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import type { AiLocalFileMatch } from "../../electron/types";

export interface AiBarFeedEntry {
  id: string;
  role: "user" | "assistant";
  text: string;
  actionBadges?: string[];
  localFiles?: AiLocalFileMatch[];
  isError?: boolean;
}

interface AiCommandBarProps {
  open: boolean;
  configured: boolean;
  hasDocument: boolean;
  running: boolean;
  liveStatus: "idle" | "connecting" | "connected" | "error";
  liveInputCaption: string;
  liveOutputCaption: string;
  entries: AiBarFeedEntry[];
  onSubmitPrompt: (prompt: string) => void;
  onQuickAudit: () => void;
  onOpenScanCleanup: () => void;
  onOpenCompress: () => void;
  onOpenLocalFile: (filePath: string) => void;
  onToggleLiveVoice: () => void;
  onOpenSettings: () => void;
  onClose: () => void;
}

export const AiCommandBar: React.FC<AiCommandBarProps> = ({
  open,
  configured,
  hasDocument,
  running,
  liveStatus,
  liveInputCaption,
  liveOutputCaption,
  entries,
  onSubmitPrompt,
  onQuickAudit,
  onOpenScanCleanup,
  onOpenCompress,
  onOpenLocalFile,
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
    <div className="fixed top-14 left-1/2 -translate-x-1/2 z-40 w-[min(680px,calc(100vw-24px))] rounded-2xl border border-slate-700/90 bg-slate-900/95 backdrop-blur-md shadow-2xl shadow-black/80 overflow-hidden">
      {/* Command Input Row */}
      <form
        onSubmit={handleSubmit}
        className="px-3.5 py-2.5 border-b border-slate-800 flex items-center gap-2"
      >
        <Sparkles className="w-4 h-4 text-sky-400 shrink-0" />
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
              ? "Ask Egan AI… e.g. 'Move page 19 to 32', 'Audit signatures', or 'Find Smith paystub'"
              : "Paste your Gemini API key in AI Settings to activate Smart AI Mode"
          }
          className="flex-1 bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
        />

        {running && <Loader2 className="w-4 h-4 text-sky-400 animate-spin shrink-0" />}

        <button
          type="submit"
          disabled={!input.trim() || running}
          title="Send command"
          className="h-7 px-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white text-xs font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer"
        >
          <Send className="w-3 h-3" />
          <span>Ask</span>
        </button>

        <button
          type="button"
          onClick={onToggleLiveVoice}
          title={isLiveActive ? "Stop Live Gemini Voice" : "Talk with Live Gemini Voice"}
          className={`h-7 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 shrink-0 transition cursor-pointer ${
            isLiveActive
              ? "bg-rose-600 hover:bg-rose-500 text-white animate-pulse"
              : "bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200"
          }`}
        >
          {isLiveActive ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5 text-sky-400" />}
          <span>{isLiveActive ? "Stop" : "Mic"}</span>
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          title="Smart AI Settings & API Key"
          className="h-7 w-7 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 flex items-center justify-center shrink-0 cursor-pointer"
        >
          <Settings className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={onClose}
          title="Close (Esc)"
          className="h-7 w-7 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 flex items-center justify-center shrink-0 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </form>

      {/* Setup Banner when not configured */}
      {!configured && (
        <div className="px-4 py-2.5 bg-amber-950/50 border-b border-amber-500/30 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-amber-200">
            <KeyRound className="w-4 h-4 text-amber-400 shrink-0" />
            <span>Paste your Google AI Studio Gemini API key once to enable Smart AI Mode.</span>
          </div>
          <button
            onClick={onOpenSettings}
            className="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            Open AI Settings
          </button>
        </div>
      )}

      {/* Quick Action Chips */}
      <div className="px-3.5 py-2 bg-slate-950/50 border-b border-slate-800/80 flex flex-wrap items-center gap-1.5">
        <button
          onClick={onQuickAudit}
          disabled={!hasDocument || running}
          className="px-2.5 py-1 rounded-full bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700/80 text-[11px] font-medium text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <ShieldCheck className="w-3 h-3 text-emerald-400" />
          <span>Audit Signatures</span>
        </button>
        <button
          onClick={() => {
            setInput("Find file: ");
            inputRef.current?.focus();
          }}
          className="px-2.5 py-1 rounded-full bg-slate-800 hover:bg-slate-700 border border-slate-700/80 text-[11px] font-medium text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <FileSearch className="w-3 h-3 text-sky-400" />
          <span>Find Local File</span>
        </button>
        <button
          onClick={onOpenScanCleanup}
          disabled={!hasDocument}
          className="px-2.5 py-1 rounded-full bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700/80 text-[11px] font-medium text-slate-200 cursor-pointer"
        >
          Clean Up Scans
        </button>
        <button
          onClick={onOpenCompress}
          disabled={!hasDocument}
          className="px-2.5 py-1 rounded-full bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700/80 text-[11px] font-medium text-slate-200 cursor-pointer"
        >
          Compress PDF
        </button>
      </div>

      {/* Live Voice Status Strip */}
      {isLiveActive && (
        <div className="px-4 py-2.5 bg-rose-950/35 border-b border-rose-500/30 space-y-1">
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-2 text-rose-200 font-medium">
              <span className="w-2 h-2 rounded-full bg-rose-400 animate-ping" />
              <span>
                {liveStatus === "connecting"
                  ? "Connecting to Gemini Live Voice…"
                  : "Listening… speak naturally or click Stop"}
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

      {/* Results / Conversation Feed */}
      {entries.length > 0 && (
        <div className="p-3.5 max-h-72 overflow-y-auto space-y-2.5">
          {entries.map((entry) => (
            <div
              key={entry.id}
              className={`rounded-xl px-3 py-2 text-xs ${
                entry.role === "user"
                  ? "bg-slate-800/80 text-slate-200 ml-8"
                  : entry.isError
                    ? "bg-rose-950/60 border border-rose-500/35 text-rose-200 mr-4"
                    : "bg-slate-950/80 border border-slate-800 text-slate-100 mr-4"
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
                        <span>Open Tab</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
          <div ref={feedEndRef} />
        </div>
      )}
    </div>
  );
};
