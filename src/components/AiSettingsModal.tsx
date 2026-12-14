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
    <div className="fixed inset-0 z-50 bg-[#0c1f33]/65 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-lg border-2 border-[#c4a265] bg-[#fffaf3] text-[#1c1915] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 bg-[#0c1f33] border-b border-[#c4a265]/40 flex items-center justify-between text-[#fffaf3]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 bg-[#16304a] border border-[#c4a265]/45 flex items-center justify-center">
              <Sparkles className="w-4 h-4 text-[#c4a265]" />
            </div>
            <div>
              <h2 className="font-egan-display text-sm font-semibold">Smart AI Settings</h2>
              <p className="text-[11px] text-[#cfc4b3]">
                100% local until you run an AI tool &mdash; encrypted key in OS Keychain
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-[#cfc4b3] hover:text-[#fffaf3] hover:bg-[#16304a] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-5 space-y-5 max-h-[78vh] overflow-y-auto">
          {/* API Key section */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-[#0c1f33] flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-[#a67c3d]" />
                <span>Google AI Studio Gemini API Key</span>
              </label>
              {status.configured && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#2f5d50]/10 border border-[#2f5d50]/35 text-[10px] font-semibold text-[#2f5d50]">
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
                  className="w-full h-9 pl-3 pr-9 bg-[#f6f1e8] border border-[#cfc4b3] text-xs text-[#1c1915] placeholder:text-[#6b6459] focus:outline-none focus:border-[#0c1f33]"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6b6459] hover:text-[#1c1915] cursor-pointer"
                  title={showKey ? "Hide key" : "Show key"}
                >
                  {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
              <button
                type="button"
                onClick={() => void handlePasteKey()}
                title="Paste API key from clipboard"
                className="h-9 px-2.5 bg-[#ede6d9] hover:bg-[#dfd6c7] border border-[#cfc4b3] text-xs font-medium text-[#0c1f33] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ClipboardPaste className="w-3.5 h-3.5 text-[#85602e] shrink-0" />
                <span>Paste</span>
              </button>
              <button
                type="button"
                onClick={() => void handleTest()}
                disabled={testing}
                className="h-9 px-3 bg-[#ede6d9] hover:bg-[#dfd6c7] border border-[#cfc4b3] text-xs font-medium text-[#1c1915] whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
              >
                {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Test Connection"}
              </button>
            </div>

            <div className="flex items-center justify-between text-[11px] text-[#6b6459]">
              <span>
                Get or manage keys at{" "}
                <a
                  href="https://aistudio.google.com/apikey"
                  target="_blank"
                  rel="noreferrer"
                  className="text-[#85602e] font-medium hover:underline"
                >
                  aistudio.google.com/apikey
                </a>
              </span>
              {status.configured && (
                <button
                  type="button"
                  onClick={() => void handleClearKey()}
                  className="text-[#8f3d32] hover:underline inline-flex items-center gap-1 cursor-pointer"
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
              <label className="text-xs font-semibold text-[#0c1f33]">
                Approved Local Search Folders (Read-Only)
              </label>
              <button
                type="button"
                onClick={() => void handleAddFolder()}
                className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#ede6d9] hover:bg-[#dfd6c7] border border-[#cfc4b3] text-[11px] font-medium text-[#0c1f33] cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5 text-[#85602e]" />
                <span>Add Folder</span>
              </button>
            </div>
            <p className="text-[11px] text-[#6b6459]">
              AI can search and open files in these folders, never edit or delete files on disk.
            </p>
            <div className="space-y-1.5 max-h-32 overflow-y-auto">
              {searchFolders.length === 0 ? (
                <div className="text-[11px] text-[#6b6459] italic px-3 py-2 bg-[#f6f1e8] border border-[#cfc4b3]">
                  No folders added. Click Add Folder to allow local file search.
                </div>
              ) : (
                searchFolders.map((folder) => (
                  <div
                    key={folder}
                    className="flex items-center justify-between gap-2 px-3 py-1.5 bg-[#f6f1e8] border border-[#cfc4b3] text-[11px] text-[#1c1915]"
                  >
                    <span className="truncate" title={folder}>
                      {folder}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setSearchFolders((prev) => prev.filter((item) => item !== folder))
                      }
                      className="text-[#6b6459] hover:text-[#8f3d32] shrink-0 cursor-pointer"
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
              <label className="text-xs font-semibold text-[#0c1f33] flex items-center gap-1.5">
                <Volume2 className="w-3.5 h-3.5 text-[#a67c3d]" />
                <span>Live Voice</span>
              </label>
              <select
                value={voiceName}
                onChange={(e) => setVoiceName(e.target.value)}
                className="w-full h-9 px-2.5 bg-[#f6f1e8] border border-[#cfc4b3] text-xs text-[#1c1915] focus:outline-none focus:border-[#0c1f33]"
              >
                {VOICE_OPTIONS.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-between p-3 bg-[#f6f1e8] border border-[#cfc4b3]">
              <div className="pr-2">
                <div className="text-xs font-semibold text-[#0c1f33] flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-[#85602e]" />
                  <span>Web Lookup</span>
                </div>
                <div className="text-[10px] text-[#6b6459] mt-0.5">
                  Off by default. Lets AI look up public guidelines/forms.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={enableWebSearch}
                onClick={() => setEnableWebSearch((v) => !v)}
                className={`relative w-10 h-5 rounded-full transition shrink-0 cursor-pointer ${
                  enableWebSearch ? "bg-[#2f5d50]" : "bg-[#cfc4b3]"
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
              className={`px-3 py-2 border text-xs flex items-center gap-2 ${
                feedback.ok
                  ? "bg-[#2f5d50]/10 border-[#2f5d50]/40 text-[#2f5d50]"
                  : "bg-[#8f3d32]/10 border-[#8f3d32]/40 text-[#8f3d32]"
              }`}
            >
              {feedback.ok && <CheckCircle2 className="w-4 h-4 text-[#2f5d50] shrink-0" />}
              <span>{feedback.text}</span>
            </div>
          )}

          <div className="pt-1 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 bg-[#ede6d9] hover:bg-[#dfd6c7] border border-[#cfc4b3] text-xs font-medium text-[#1c1915] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-9 px-4 bg-[#0c1f33] hover:bg-[#16304a] text-xs font-semibold text-[#fffaf3] disabled:opacity-50 cursor-pointer"
            >
              {saving ? "Saving…" : "Save Settings"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
