import React, { useState } from "react";
import { CheckCircle2, Download, FileUp, Loader2, Minimize2, X } from "lucide-react";
import type { ActiveLoanContext, PageRef, SourceAsset } from "../types/pdf";
import { compressPdfToTargetMb, type CompressionResult } from "../lib/pdfRender";

interface CompressModalProps {
  sources: Map<string, SourceAsset>;
  pages: PageRef[];
  documentName: string;
  activeLoan: ActiveLoanContext | null;
  onApplyCompressedBytes: (bytes: Uint8Array) => Promise<void>;
  onSaveCompressedToEncompass: (bytes: Uint8Array) => void;
  onClose: () => void;
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const CompressModal: React.FC<CompressModalProps> = ({
  sources,
  pages,
  documentName,
  activeLoan,
  onApplyCompressedBytes,
  onSaveCompressedToEncompass,
  onClose,
}) => {
  const [targetMb, setTargetMb] = useState<number>(10);
  const [customMb, setCustomMb] = useState<string>("10");
  const [grayscale, setGrayscale] = useState(false);
  const [flatten, setFlatten] = useState(true);
  const [running, setRunning] = useState(false);
  const [progressText, setProgressText] = useState("");
  const [progressPct, setProgressPct] = useState(0);
  const [result, setResult] = useState<CompressionResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleCompress = async () => {
    setRunning(true);
    setError(null);
    setResult(null);
    try {
      const target = Math.min(50, Math.max(0.5, Number.isFinite(targetMb) ? targetMb : 10));
      const res = await compressPdfToTargetMb(
        sources,
        pages,
        target,
        { grayscale, flatten },
        (label, pct) => {
          setProgressText(label);
          setProgressPct(pct);
        }
      );
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  const handleExportCopy = async () => {
    if (!result || !window.clearPdf) return;
    const stem = documentName.replace(/\.pdf$/i, "") || "document";
    await window.clearPdf.savePdfAs(result.bytes, `${stem}-compressed.pdf`);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Minimize2 className="w-4 h-4 text-emerald-400" />
            <h2 className="text-sm font-semibold text-slate-100">Shrink Under Target MB</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-2">
              Portal Upload Limit
            </label>
            <div className="grid grid-cols-4 gap-2 mb-2">
              {[5, 10, 20, 25].map((mb) => (
                <button
                  key={mb}
                  onClick={() => {
                    setTargetMb(mb);
                    setCustomMb(String(mb));
                  }}
                  className={`py-2 rounded-lg text-xs font-medium border transition cursor-pointer ${
                    targetMb === mb
                      ? "bg-emerald-600/25 border-emerald-500 text-emerald-300"
                      : "bg-slate-800 border-slate-700 text-slate-300 hover:border-slate-500"
                  }`}
                >
                  Under {mb} MB
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-400">Custom limit (MB):</span>
              <input
                type="number"
                step="0.5"
                min="0.5"
                value={customMb}
                onChange={(e) => {
                  setCustomMb(e.target.value);
                  const n = parseFloat(e.target.value);
                  if (!Number.isNaN(n) && n > 0) setTargetMb(n);
                }}
                className="w-24 px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div className="space-y-2 pt-1">
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={grayscale}
                onChange={(e) => setGrayscale(e.target.checked)}
                className="rounded border-slate-600 bg-slate-800 text-emerald-500"
              />
              <span>Convert scans to crisp grayscale (much smaller files)</span>
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={flatten}
                onChange={(e) => setFlatten(e.target.checked)}
                className="rounded border-slate-600 bg-slate-800 text-emerald-500"
              />
              <span>Lock in all changes (forms &amp; signatures) for lender portals</span>
            </label>
          </div>

          {running && (
            <div className="bg-slate-800/70 border border-slate-700 rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span className="flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
                  <span>{progressText || "Compressing…"}</span>
                </span>
                <span>{progressPct}%</span>
              </div>
              <div className="h-1.5 bg-slate-900 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-all"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-300">
              {error}
            </div>
          )}

          {result && (
            <div className="bg-slate-800/80 border border-slate-700 rounded-xl p-3.5 space-y-3">
              <div className="flex items-start gap-2.5">
                <CheckCircle2
                  className={`w-4 h-4 mt-0.5 shrink-0 ${
                    result.hitTarget ? "text-emerald-400" : "text-amber-400"
                  }`}
                />
                <div className="text-xs space-y-1">
                  <div className="font-semibold text-slate-100">
                    {formatMb(result.originalBytes)} → {formatMb(result.finalBytes)}
                  </div>
                  <div className="text-slate-400">
                    Preset: {result.presetLabel}
                    {!result.hitTarget &&
                      ` (smallest readable size reached; target was ${targetMb} MB)`}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  onClick={async () => {
                    await onApplyCompressedBytes(result.bytes);
                    onClose();
                  }}
                  className="flex-1 py-1.5 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium cursor-pointer"
                >
                  Apply to Document
                </button>
                <button
                  onClick={handleExportCopy}
                  className="py-1.5 px-3 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-100 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Save Copy…</span>
                </button>
                <button
                  onClick={() => {
                    onSaveCompressedToEncompass(result.bytes);
                    onClose();
                  }}
                  title={
                    activeLoan
                      ? `Upload compressed PDF to ${activeLoan.borrowerName} (#${activeLoan.loanNumber})`
                      : "Choose a loan and upload compressed PDF to Encompass eFolder"
                  }
                  className="w-full py-1.5 px-3 rounded-lg bg-sky-600/25 hover:bg-sky-600/35 border border-sky-500/40 text-sky-300 text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <FileUp className="w-3.5 h-3.5" />
                  <span>Save Compressed PDF to eFolder…</span>
                </button>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
            <button
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium cursor-pointer"
            >
              Close
            </button>
            <button
              onClick={handleCompress}
              disabled={running || pages.length === 0}
              className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-medium cursor-pointer"
            >
              {running ? "Compressing…" : "Compress PDF"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
