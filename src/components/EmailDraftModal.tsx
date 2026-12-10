import React, { useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  Loader2,
  Mail,
  Paperclip,
  Sparkles,
  X,
} from "lucide-react";

export interface EmailDraftInitialValues {
  to?: string[];
  cc?: string[];
  subject?: string;
  body?: string;
  attachCurrentPdf?: boolean;
}

interface EmailDraftModalProps {
  documentName: string;
  totalPages: number;
  aiConfigured: boolean;
  outlookConnected: boolean;
  outlookEmail?: string;
  initial?: EmailDraftInitialValues | null;
  onBuildPdfBytes: () => Promise<Uint8Array>;
  onOpenAiSettings: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
  onClose: () => void;
}

function parseAddressList(raw: string): string[] {
  return raw
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export const EmailDraftModal: React.FC<EmailDraftModalProps> = ({
  documentName,
  totalPages,
  aiConfigured,
  outlookConnected,
  outlookEmail,
  initial,
  onBuildPdfBytes,
  onOpenAiSettings,
  onNotify,
  onClose,
}) => {
  const defaultSubject =
    initial?.subject || (documentName ? documentName.replace(/\.pdf$/i, "") : "Closing Documents");

  const [toInput, setToInput] = useState((initial?.to || []).join(", "));
  const [ccInput, setCcInput] = useState((initial?.cc || []).join(", "));
  const [subject, setSubject] = useState(defaultSubject);
  const [body, setBody] = useState(
    initial?.body ?? `Hi,\n\nPlease find the attached document (${documentName}).\n\nThank you,`
  );
  const [attachPdf, setAttachPdf] = useState(initial?.attachCurrentPdf ?? true);

  const [aiPrompt, setAiPrompt] = useState("");
  const [aiGenerating, setAiGenerating] = useState(false);
  const [submittingTarget, setSubmittingTarget] = useState<"desktop" | "cloud" | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const handleAiWrite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiPrompt.trim() || !window.clearPdf?.outlook) return;
    if (!aiConfigured) {
      onOpenAiSettings();
      onNotify("Add your Gemini API key in AI Settings to draft emails with AI.", true);
      return;
    }

    setAiGenerating(true);
    setFeedback(null);
    try {
      const res = await window.clearPdf.outlook.draftEmailWithAi({
        instructions: aiPrompt.trim(),
        documentName,
      });
      if (!res.ok) {
        setFeedback({ ok: false, text: res.error || "Could not write email draft." });
        return;
      }
      if (res.to && res.to.length > 0) setToInput(res.to.join(", "));
      if (res.cc && res.cc.length > 0) setCcInput(res.cc.join(", "));
      if (res.subject) setSubject(res.subject);
      if (res.body) setBody(res.body);
      setAiPrompt("");
      setFeedback({ ok: true, text: "Draft written — review below and pop open Outlook when ready." });
    } finally {
      setAiGenerating(false);
    }
  };

  const handleCreateDraft = async (target: "desktop" | "cloud") => {
    if (!window.clearPdf?.outlook) return;
    setSubmittingTarget(target);
    setFeedback(null);
    try {
      const bytes = attachPdf ? await onBuildPdfBytes() : undefined;
      const res = await window.clearPdf.outlook.createDraft({
        to: parseAddressList(toInput),
        cc: parseAddressList(ccInput),
        subject: subject.trim() || defaultSubject,
        body,
        filename: attachPdf ? documentName : undefined,
        bytes,
        target,
      });
      if (!res.ok) {
        setFeedback({ ok: false, text: res.error || "Could not open Outlook draft." });
        return;
      }
      onNotify(res.message || "Opened Outlook draft with your PDF attached.");
      onClose();
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : "Failed to prepare email attachment.",
      });
    } finally {
      setSubmittingTarget(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-xl rounded-2xl border border-slate-700/90 bg-slate-900 shadow-2xl shadow-black/80 overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-sky-500/15 border border-sky-500/30 flex items-center justify-center shrink-0">
              <Mail className="w-4 h-4 text-sky-400" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-100">Draft Email With Final PDF</h2>
              <p className="text-[11px] text-slate-400 truncate">
                Opens in Outlook for your review — never auto-sends without your click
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

        <div className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
          {/* AI Writer Strip */}
          <form
            onSubmit={handleAiWrite}
            className="rounded-xl bg-slate-950/90 border border-sky-500/30 p-3 space-y-2"
          >
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-sky-300">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Tell AI What to Say (Optional)</span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                placeholder="e.g. Tell Sarah at Title here's the signed addendum, please confirm receipt"
                className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
              />
              <button
                type="submit"
                disabled={!aiPrompt.trim() || aiGenerating}
                className="h-8 px-3 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white text-xs font-medium inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                {aiGenerating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                <span>Write Draft</span>
              </button>
            </div>
          </form>

          {/* Draft Fields */}
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-300 mb-1">To</label>
                <input
                  type="text"
                  value={toInput}
                  onChange={(e) => setToInput(e.target.value)}
                  placeholder="name@company.com, other@company.com"
                  className="w-full h-8 px-2.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-300 mb-1">CC</label>
                <input
                  type="text"
                  value={ccInput}
                  onChange={(e) => setCcInput(e.target.value)}
                  placeholder="Optional CC emails"
                  className="w-full h-8 px-2.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-300 mb-1">Subject</label>
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="w-full h-8 px-2.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-300 mb-1">Message</label>
              <textarea
                rows={5}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                className="w-full p-2.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-100 leading-relaxed focus:outline-none focus:border-sky-500 resize-y"
              />
            </div>

            {/* Attachment pill */}
            <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-950/70 border border-slate-800 cursor-pointer">
              <div className="flex items-center gap-2 min-w-0">
                <input
                  type="checkbox"
                  checked={attachPdf}
                  onChange={(e) => setAttachPdf(e.target.checked)}
                  className="rounded border-slate-600 bg-slate-900 text-sky-500"
                />
                <Paperclip className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                <span className="font-medium text-slate-100 truncate">{documentName}</span>
                <span className="text-[11px] text-slate-400 shrink-0">({totalPages}p)</span>
              </div>
              <span className="text-[10px] text-emerald-400 font-medium shrink-0">
                Final PDF Included
              </span>
            </label>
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

          {/* Action Buttons */}
          <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
            >
              Cancel
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={Boolean(submittingTarget)}
                onClick={() => void handleCreateDraft("desktop")}
                className="h-9 px-3.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-semibold text-slate-100 inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                {submittingTarget === "desktop" ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Mail className="w-3.5 h-3.5 text-sky-400" />
                )}
                <span>Open Desktop Outlook</span>
              </button>

              {outlookConnected && (
                <button
                  type="button"
                  disabled={Boolean(submittingTarget)}
                  onClick={() => void handleCreateDraft("cloud")}
                  title={`Save draft in ${outlookEmail || "Microsoft 365"} & pop open`}
                  className="h-9 px-3.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  {submittingTarget === "cloud" ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ExternalLink className="w-3.5 h-3.5" />
                  )}
                  <span>Open Outlook 365 Draft</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
