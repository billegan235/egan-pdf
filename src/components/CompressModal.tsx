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
    <div className="fixed inset-0 z-50 bg-[#0c1f33]/65 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#fffaf3] border-2 border-[#c4a265] shadow-2xl overflow-hidden text-[#1c1915]">
        <div className="px-5 py-3.5 bg-[#0c1f33] border-b border-[#c4a265]/40 flex items-center justify-between text-[#fffaf3]">
          <div className="flex items-center gap-2">
            <Minimize2 className="w-4 h-4 text-[#c4a265]" />
            <h2 className="font-egan-display text-sm font-semibold">Shrink Under Target MB</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 hover:bg-[#16304a] text-[#cfc4b3] hover:text-[#fffaf3] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#0c1f33] mb-2">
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
                  className={`py-2 text-xs font-semibold border transition cursor-pointer ${
                    targetMb === mb
                      ? "bg-[#2f5d50] border-[#2f5d50] text-[#fffaf3]"
                      : "bg-[#f6f1e8] border-[#cfc4b3] text-[#1c1915] hover:border-[#a67c3d]"
                  }`}
                >
                  Under {mb} MB
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-[#6b6459]">Custom limit (MB):</span>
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
                className="w-24 px-2.5 py-1 bg-[#f6f1e8] border border-[#cfc4b3] text-xs text-[#1c1915] focus:outline-none focus:border-[#0c1f33]"
              />
            </div>
          </div>

          <div className="space-y-2 pt-1">
            <label className="flex items-center gap-2 text-xs text-[#1c1915] cursor-pointer">
              <input
                type="checkbox"
                checked={grayscale}
                onChange={(e) => setGrayscale(e.target.checked)}
                className="border-[#cfc4b3] bg-[#f6f1e8] accent-[#2f5d50]"
              />
              <span>Convert scans to crisp grayscale (much smaller files)</span>
            </label>
            <label className="flex items-center gap-2 text-xs text-[#1c1915] cursor-pointer">
              <input
                type="checkbox"
                checked={flatten}
                onChange={(e) => setFlatten(e.target.checked)}
                className="border-[#cfc4b3] bg-[#f6f1e8] accent-[#2f5d50]"
              />
              <span>Lock in all changes (forms &amp; signatures) for lender portals</span>
            </label>
          </div>

          {running && (
            <div className="bg-[#ede6d9] border border-[#cfc4b3] p-3 space-y-2">
              <div className="flex items-center justify-between text-xs text-[#1c1915]">
                <span className="flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2f5d50]" />
                  <span>{progressText || "Compressing…"}</span>
                </span>
                <span className="font-mono">{progressPct}%</span>
              </div>
              <div className="h-1.5 bg-[#dfd6c7] overflow-hidden">
                <div
                  className="h-full bg-[#2f5d50] transition-all"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 bg-[#8f3d32]/10 border border-[#8f3d32]/40 text-xs text-[#8f3d32]">
              {error}
            </div>
          )}

          {result && (
            <div className="bg-[#f6f1e8] border border-[#cfc4b3] p-3.5 space-y-3">
              <div className="flex items-start gap-2.5">
                <CheckCircle2
                  className={`w-4 h-4 mt-0.5 shrink-0 ${
                    result.hitTarget ? "text-[#2f5d50]" : "text-[#a67c3d]"
                  }`}
                />
                <div className="text-xs space-y-1">
                  <div className="font-semibold text-[#0c1f33]">
                    {formatMb(result.originalBytes)} &rarr; {formatMb(result.finalBytes)}
                  </div>
                  <div className="text-[#6b6459]">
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
                  className="flex-1 py-1.5 px-3 bg-[#2f5d50] hover:bg-[#244a3f] text-[#fffaf3] text-xs font-semibold cursor-pointer"
                >
                  Apply to Document
                </button>
                <button
                  onClick={handleExportCopy}
                  className="py-1.5 px-3 bg-[#ede6d9] hover:bg-[#dfd6c7] border border-[#cfc4b3] text-[#1c1915] text-xs font-medium flex items-center gap-1.5 cursor-pointer"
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
                  className="w-full py-1.5 px-3 bg-[#0c1f33] hover:bg-[#16304a] border border-[#c4a265] text-[#fffaf3] text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <FileUp className="w-3.5 h-3.5 text-[#c4a265]" />
                  <span>Save Compressed PDF to eFolder…</span>
                </button>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-[#d9d0c2]">
            <button
              onClick={onClose}
              className="px-3 py-1.5 bg-[#ede6d9] hover:bg-[#dfd6c7] border border-[#cfc4b3] text-[#1c1915] text-xs font-medium cursor-pointer"
            >
              Close
            </button>
            <button
              onClick={handleCompress}
              disabled={running || pages.length === 0}
              className="px-4 py-1.5 bg-[#2f5d50] hover:bg-[#244a3f] disabled:opacity-40 text-[#fffaf3] text-xs font-semibold cursor-pointer"
            >
              {running ? "Compressing…" : "Compress PDF"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
