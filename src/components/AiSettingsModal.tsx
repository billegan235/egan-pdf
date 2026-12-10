import React, { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ClipboardPaste,
  Eye,
  EyeOff,
  FolderPlus,
  Globe,
  KeyRound,
  Loader2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import type { AiSettings, AiStatus } from "../../electron/types";

interface AiSettingsModalProps {
  status: AiStatus;
  onStatusUpdated: (next: AiStatus) => void;
  onClose: () => void;
}

const VOICE_OPTIONS = [
  { id: "Aoede", label: "Aoede — Warm & Clear (Default)" },
  { id: "Puck", label: "Puck — Crisp & Upbeat" },
  { id: "Charon", label: "Charon — Calm & Steady" },
  { id: "Kore", label: "Kore — Direct & Polished" },
  { id: "Fenrir", label: "Fenrir — Deep & Confident" },
];

export const AiSettingsModal: React.FC<AiSettingsModalProps> = ({
  status,
  onStatusUpdated,
  onClose,
}) => {
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [searchFolders, setSearchFolders] = useState<string[]>(status.settings.searchFolders);
  const [enableWebSearch, setEnableWebSearch] = useState<boolean>(status.settings.enableWebSearch);
  const [voiceName, setVoiceName] = useState<string>(status.settings.voiceName || "Aoede");

  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const keyInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!status.configured) {
      window.setTimeout(() => keyInputRef.current?.focus(), 40);
    }
  }, [status.configured]);

  const handlePasteKey = async () => {
    try {
      const clipText = window.clearPdf?.readClipboardText
        ? await window.clearPdf.readClipboardText()
        : await navigator.clipboard.readText();
      const trimmed = (clipText || "").trim();
      if (!trimmed) {
        setFeedback({
          ok: false,
          text: "Your clipboard is empty. Copy the key from Google AI Studio first.",
        });
        return;
      }
      setApiKeyInput(trimmed);
      setFeedback({
        ok: true,
        text: "Pasted key from clipboard — click Test Connection or Save Settings.",
      });
    } catch {
      setFeedback({
        ok: false,
        text: "Could not read clipboard automatically — click the box and press ⌘V (or right-click → Paste).",
      });
    }
  };

  const buildSettingsPayload = (): AiSettings => ({
    searchFolders,
    enableWebSearch,
    voiceName,
  });

  const handleTest = async () => {
    if (!window.clearPdf?.ai) return;
    setTesting(true);
    setFeedback(null);
    try {
      const res = await window.clearPdf.ai.testConnection(apiKeyInput.trim() || undefined);
      if (res.ok) {
        setFeedback({
          ok: true,
          text: `Connected cleanly to Google Gemini (${res.model || status.model}).`,
        });
      } else {
        setFeedback({ ok: false, text: res.error || "Connection test failed." });
      }
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!window.clearPdf?.ai) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await window.clearPdf.ai.saveSettings({
        apiKey: apiKeyInput.trim() || undefined,
        settings: buildSettingsPayload(),
      });
      if (!res.ok || !res.status) {
        setFeedback({ ok: false, text: res.error || "Could not save AI settings." });
        return;
      }
      onStatusUpdated(res.status);
      setApiKeyInput("");
      setFeedback({
        ok: true,
        text: "Saved securely in your OS Keychain.",
      });
      window.setTimeout(onClose, 500);
    } finally {
      setSaving(false);
    }
  };

  const handleClearKey = async () => {
    if (!window.clearPdf?.ai) return;
    const res = await window.clearPdf.ai.clearApiKey();
    onStatusUpdated(res.status);
    setApiKeyInput("");
    setFeedback({ ok: true, text: "Removed saved Gemini API key from OS Keychain." });
  };

  const handleAddFolder = async () => {
    if (!window.clearPdf?.ai) return;
    const folder = await window.clearPdf.ai.pickSearchFolder();
    if (!folder) return;
    setSearchFolders((prev) => (prev.includes(folder) ? prev : [...prev, folder]));
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-2xl border border-slate-700/90 bg-slate-900 shadow-2xl shadow-black/80 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-sky-500/15 border border-sky-500/30 flex items-center justify-center">
              <Sparkles className="w-4 h-4 text-sky-400" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-100">Smart AI Settings</h2>
              <p className="text-[11px] text-slate-400">
                100% local until you run an AI tool — encrypted key in OS Keychain
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-5 space-y-5 max-h-[78vh] overflow-y-auto">
          {/* API Key section */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-slate-200 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-sky-400" />
                <span>Google AI Studio Gemini API Key</span>
              </label>
              {status.configured && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-medium text-emerald-300">
                  <ShieldCheck className="w-3 h-3" />
                  Saved in Keychain
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <div className="relative flex-1 min-w-0">
                <input
                  ref={keyInputRef}
                  type={showKey ? "text" : "password"}
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                  placeholder={
                    status.configured
                      ? "•••••••••••••••••••••• (leave blank to keep)"
                      : "Paste AQ. or AIza key from Google AI Studio"
                  }
                  autoComplete="off"
                  className="w-full h-9 pl-3 pr-9 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 cursor-pointer"
                  title={showKey ? "Hide key" : "Show key"}
                >
                  {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
              <button
                type="button"
                onClick={() => void handlePasteKey()}
                title="Paste API key from clipboard"
                className="h-9 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-sky-300 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ClipboardPaste className="w-3.5 h-3.5 shrink-0" />
                <span>Paste</span>
              </button>
              <button
                type="button"
                onClick={() => void handleTest()}
                disabled={testing}
                className="h-9 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
              >
                {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Test Connection"}
              </button>
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>
                Get or manage keys at{" "}
                <a
                  href="https://aistudio.google.com/apikey"
                  target="_blank"
                  rel="noreferrer"
                  className="text-sky-400 hover:underline"
                >
                  aistudio.google.com/apikey
                </a>
              </span>
              {status.configured && (
                <button
                  type="button"
                  onClick={() => void handleClearKey()}
                  className="text-rose-400 hover:text-rose-300 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Clear Saved Key</span>
                </button>
              )}
            </div>
          </div>

          {/* Approved Local Search Folders */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-slate-200">
                Approved Local Search Folders (Read-Only)
              </label>
              <button
                type="button"
                onClick={() => void handleAddFolder()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-medium text-sky-300 cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                <span>Add Folder</span>
              </button>
            </div>
            <p className="text-[11px] text-slate-400">
              AI can search and open files in these folders, never edit or delete files on disk.
            </p>
            <div className="space-y-1.5 max-h-32 overflow-y-auto">
              {searchFolders.length === 0 ? (
                <div className="text-[11px] text-slate-500 italic px-3 py-2 rounded-lg bg-slate-950/60 border border-slate-800">
                  No folders added. Click Add Folder to allow local file search.
                </div>
              ) : (
                searchFolders.map((folder) => (
                  <div
                    key={folder}
                    className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-slate-300"
                  >
                    <span className="truncate" title={folder}>
                      {folder}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setSearchFolders((prev) => prev.filter((item) => item !== folder))
                      }
                      className="text-slate-500 hover:text-rose-400 shrink-0 cursor-pointer"
                      title="Remove folder"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Voice & Web Search options */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-200 flex items-center gap-1.5">
                <Volume2 className="w-3.5 h-3.5 text-sky-400" />
                <span>Live Voice</span>
              </label>
              <select
                value={voiceName}
                onChange={(e) => setVoiceName(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
              >
                {VOICE_OPTIONS.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-between p-3 rounded-xl bg-slate-950/70 border border-slate-800">
              <div className="pr-2">
                <div className="text-xs font-medium text-slate-200 flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-slate-400" />
                  <span>Web Lookup</span>
                </div>
                <div className="text-[10px] text-slate-400 mt-0.5">
                  Off by default. Lets AI look up public guidelines/forms.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={enableWebSearch}
                onClick={() => setEnableWebSearch((v) => !v)}
                className={`relative w-10 h-5 rounded-full transition shrink-0 cursor-pointer ${
                  enableWebSearch ? "bg-sky-600" : "bg-slate-700"
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                    enableWebSearch ? "translate-x-5" : "translate-x-0"
                  }`}
                />
              </button>
            </div>
          </div>

          {feedback && (
            <div
              className={`px-3 py-2 rounded-lg border text-xs flex items-center gap-2 ${
                feedback.ok
                  ? "bg-emerald-950/70 border-emerald-600/40 text-emerald-200"
                  : "bg-rose-950/70 border-rose-600/40 text-rose-200"
              }`}
            >
              {feedback.ok && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />}
              <span>{feedback.text}</span>
            </div>
          )}

          <div className="pt-1 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-9 px-4 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
            >
              {saving ? "Saving…" : "Save Settings"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
