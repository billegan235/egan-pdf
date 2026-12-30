import React, { useEffect, useMemo, useRef, useState } from "react";
import { ExternalLink, FileOutput, Loader2, Printer, X } from "lucide-react";
import type { PrintDeviceInfo, PrintDuplexMode } from "../../electron/types";
import { resolvePagesToPrint, type PrintPageSelectionMode } from "../lib/printHelper";

interface PrintModalProps {
  documentName: string;
  totalPages: number;
  currentPage: number;
  selectedPageNumbers: number[];
  busy: boolean;
  busyLabel: string;
  error: string | null;
  onPrint: (opts: {
    pageNumbers: number[];
    printerName: string;
    copies: number;
    color: boolean;
    duplex: PrintDuplexMode;
  }) => void;
  onOpenInSystemViewer: (pageNumbers: number[]) => void;
  onSaveAsPdf?: (pageNumbers: number[]) => void;
  onClose: () => void;
}

export const PrintModal: React.FC<PrintModalProps> = ({
  documentName,
  totalPages,
  currentPage,
  selectedPageNumbers,
  busy,
  busyLabel,
  error,
  onPrint,
  onOpenInSystemViewer,
  onSaveAsPdf,
  onClose,
}) => {
  const [mode, setMode] = useState<PrintPageSelectionMode>("all");
  const [customRange, setCustomRange] = useState(
    totalPages > 1 ? `1-${Math.min(totalPages, currentPage)}` : "1"
  );
  const [printers, setPrinters] = useState<PrintDeviceInfo[]>([]);
  const [platform, setPlatform] = useState<string>("darwin");
  const [loadingPrinters, setLoadingPrinters] = useState(true);
  const [selectedPrinter, setSelectedPrinter] = useState("");
  const [copies, setCopies] = useState(1);
  const [color, setColor] = useState(true);
  const [duplex, setDuplex] = useState<PrintDuplexMode>("simplex");

  const customInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        if (!window.clearPdf?.getPrinters) {
          if (!cancelled) setLoadingPrinters(false);
          return;
        }
        const res = await window.clearPdf.getPrinters();
        if (cancelled) return;
        setPlatform(res.platform || "darwin");
        const list = res.printers || [];
        setPrinters(list);
        const def = list.find((p) => p.isDefault) ?? list[0];
        if (def) setSelectedPrinter(def.name);
      } finally {
        if (!cancelled) setLoadingPrinters(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, onClose]);

  const resolved = useMemo(
    () => resolvePagesToPrint(mode, totalPages, currentPage, selectedPageNumbers, customRange),
    [mode, totalPages, currentPage, selectedPageNumbers, customRange]
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !resolved.ok) return;
    onPrint({
      pageNumbers: resolved.pages,
      printerName: selectedPrinter,
      copies,
      color,
      duplex,
    });
  };

  const isMac = platform === "darwin";
  const hasPrinters = printers.length > 0;
  const canSubmitDirect = !busy && resolved.ok && (hasPrinters || !isMac);

  return (
    <div
      className="fixed inset-0 z-50 bg-[#081523]/75 flex items-center justify-center p-4"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-[#fffaf3] border-2 border-[#c4a265] shadow-2xl overflow-hidden text-[#1c1915]"
      >
        <div className="px-5 py-3.5 bg-[#0c1f33] border-b border-[#c4a265]/50 flex items-center justify-between text-[#fffaf3]">
          <div className="flex items-center gap-2.5 min-w-0">
            <Printer className="w-4 h-4 text-[#c4a265] shrink-0" />
            <div className="min-w-0">
              <h2 className="font-egan-display text-sm font-bold tracking-wide truncate">
                Print PDF
              </h2>
              <p className="text-[11px] text-[#cfc4b3] truncate">{documentName}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close Print dialog"
            className="w-7 h-7 bg-[#16304a] hover:bg-[#1e3f60] border border-[#c4a265]/40 text-[#fffaf3] flex items-center justify-center cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Pages Scope */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold uppercase tracking-wider text-[#0c1f33]">
                Pages to Print
              </label>
              <span
                className={`text-xs font-semibold ${
                  resolved.ok ? "text-[#2f5d50]" : "text-[#8f3d32]"
                }`}
              >
                {resolved.ok
                  ? `Printing ${resolved.pages.length} of ${totalPages} page${
                      totalPages === 1 ? "" : "s"
                    }`
                  : "Invalid range"}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <button
                type="button"
                onClick={() => setMode("all")}
                className={`px-3 py-2 border text-left transition cursor-pointer ${
                  mode === "all"
                    ? "bg-[#0c1f33] border-[#c4a265] text-[#fffaf3] font-semibold"
                    : "bg-[#f6f1e8] hover:bg-[#ede6d9] border-[#cfc4b3] text-[#1c1915]"
                }`}
              >
                All Pages (1–{totalPages})
              </button>

              <button
                type="button"
                onClick={() => setMode("current")}
                className={`px-3 py-2 border text-left transition cursor-pointer ${
                  mode === "current"
                    ? "bg-[#0c1f33] border-[#c4a265] text-[#fffaf3] font-semibold"
                    : "bg-[#f6f1e8] hover:bg-[#ede6d9] border-[#cfc4b3] text-[#1c1915]"
                }`}
              >
                Current Page (Page {currentPage})
              </button>

              {selectedPageNumbers.length > 0 && (
                <button
                  type="button"
                  onClick={() => setMode("selected")}
                  className={`px-3 py-2 border text-left transition cursor-pointer ${
                    mode === "selected"
                      ? "bg-[#0c1f33] border-[#c4a265] text-[#fffaf3] font-semibold"
                      : "bg-[#f6f1e8] hover:bg-[#ede6d9] border-[#cfc4b3] text-[#1c1915]"
                  }`}
                >
                  Selected ({selectedPageNumbers.length} page
                  {selectedPageNumbers.length === 1 ? "" : "s"})
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setMode("custom");
                  window.setTimeout(() => customInputRef.current?.focus(), 20);
                }}
                className={`px-3 py-2 border text-left transition cursor-pointer ${
                  selectedPageNumbers.length > 0 ? "" : "col-span-2"
                } ${
                  mode === "custom"
                    ? "bg-[#0c1f33] border-[#c4a265] text-[#fffaf3] font-semibold"
                    : "bg-[#f6f1e8] hover:bg-[#ede6d9] border-[#cfc4b3] text-[#1c1915]"
                }`}
              >
                Custom Pages / Range…
              </button>
            </div>

            {mode === "custom" && (
              <div className="pt-1 space-y-1">
                <input
                  ref={customInputRef}
                  type="text"
                  value={customRange}
                  onChange={(e) => setCustomRange(e.target.value)}
                  placeholder={`e.g. 1-3, 5, 8-${Math.max(8, totalPages)}`}
                  className="w-full h-9 px-3 bg-white border border-[#c4a265] text-sm text-[#1c1915] focus:outline-none focus:ring-1 focus:ring-[#c4a265]"
                />
                {!resolved.ok && (
                  <p className="text-[11px] font-medium text-[#8f3d32]">{resolved.error}</p>
                )}
              </div>
            )}
          </div>

          {/* Printer */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold uppercase tracking-wider text-[#0c1f33]">
              Printer
            </label>
            {loadingPrinters ? (
              <div className="h-9 px-3 bg-[#f6f1e8] border border-[#cfc4b3] flex items-center gap-2 text-xs text-[#6b6459]">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#a67c3d]" />
                <span>Checking installed printers…</span>
              </div>
            ) : hasPrinters ? (
              <select
                value={selectedPrinter}
                onChange={(e) => setSelectedPrinter(e.target.value)}
                className="w-full h-9 px-2.5 bg-white border border-[#cfc4b3] text-xs font-medium text-[#1c1915] focus:outline-none focus:border-[#c4a265]"
              >
                {printers.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.displayName}
                    {p.isDefault ? " (Default)" : ""}
                  </option>
                ))}
              </select>
            ) : (
              <div className="px-3 py-2 bg-[#f6f1e8] border border-[#cfc4b3] text-xs text-[#6b6459]">
                {isMac
                  ? "No Mac printer configured — click Open in Preview below to print or save via macOS."
                  : "System print dialog will let you choose a printer."}
              </div>
            )}
          </div>

          {/* Copies, Color, Duplex */}
          <div className="grid grid-cols-3 gap-2.5 text-xs">
            <label className="space-y-1">
              <span className="block font-semibold text-[#6b6459]">Copies</span>
              <input
                type="number"
                min={1}
                max={99}
                value={copies}
                onChange={(e) =>
                  setCopies(Math.max(1, Math.min(99, parseInt(e.target.value || "1", 10) || 1)))
                }
                className="w-full h-9 px-2.5 bg-white border border-[#cfc4b3] text-xs font-semibold text-[#1c1915] focus:outline-none focus:border-[#c4a265]"
              />
            </label>

            <label className="space-y-1">
              <span className="block font-semibold text-[#6b6459]">Color</span>
              <select
                value={color ? "color" : "bw"}
                onChange={(e) => setColor(e.target.value === "color")}
                className="w-full h-9 px-2 bg-white border border-[#cfc4b3] text-xs font-medium text-[#1c1915] focus:outline-none focus:border-[#c4a265]"
              >
                <option value="color">Color</option>
                <option value="bw">Black &amp; White</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="block font-semibold text-[#6b6459]">Two-Sided</span>
              <select
                value={duplex}
                onChange={(e) => setDuplex(e.target.value as PrintDuplexMode)}
                className="w-full h-9 px-2 bg-white border border-[#cfc4b3] text-xs font-medium text-[#1c1915] focus:outline-none focus:border-[#c4a265]"
              >
                <option value="simplex">One-Sided</option>
                <option value="long-edge">Flip Long Edge</option>
                <option value="short-edge">Flip Short Edge</option>
              </select>
            </label>
          </div>

          {error && (
            <div className="p-2.5 bg-[#8f3d32]/10 border border-[#8f3d32]/40 text-xs text-[#742f26]">
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-[#ede6d9] border-t border-[#cfc4b3] flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {onSaveAsPdf && (
              <button
                type="button"
                disabled={busy || !resolved.ok}
                onClick={() => {
                  if (resolved.ok) onSaveAsPdf(resolved.pages);
                }}
                className="h-9 px-3 bg-[#fffaf3] hover:bg-[#f6f1e8] disabled:opacity-45 border border-[#c4a265] text-[#0c1f33] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <FileOutput className="w-3.5 h-3.5 text-[#2f5d50]" />
                <span>Save as PDF…</span>
              </button>
            )}
            <button
              type="button"
              disabled={busy || !resolved.ok}
              onClick={() => {
                if (resolved.ok) onOpenInSystemViewer(resolved.pages);
              }}
              className="h-9 px-3 bg-[#fffaf3] hover:bg-[#f6f1e8] disabled:opacity-45 border border-[#cfc4b3] text-[#0c1f33] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5 text-[#a67c3d]" />
              <span>{isMac ? "Open in Preview…" : "Open in System Viewer…"}</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="h-9 px-3 text-xs font-medium text-[#6b6459] hover:text-[#1c1915] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!canSubmitDirect}
              className="h-9 px-4 bg-[#0c1f33] hover:bg-[#16304a] disabled:opacity-45 border border-[#c4a265] text-[#fffaf3] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              {busy ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#c4a265]" />
                  <span>{busyLabel || "Printing…"}</span>
                </>
              ) : (
                <>
                  <Printer className="w-3.5 h-3.5 text-[#c4a265]" />
                  <span>Print</span>
                </>
              )}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
