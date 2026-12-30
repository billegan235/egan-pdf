import React, { useEffect, useMemo, useRef, useState } from "react";
import { FileOutput, FilePlus2, Loader2, X } from "lucide-react";
import { resolvePagesToPrint, type PrintPageSelectionMode } from "../lib/printHelper";
import { buildSuggestedPagesFilename, formatPageRangeInput } from "../lib/savePagesHelper";

interface SavePagesModalProps {
  documentName: string;
  totalPages: number;
  currentPage: number;
  selectedPageNumbers: number[];
  busy: boolean;
  error: string | null;
  onSaveAsPdf: (opts: { pageNumbers: number[]; openInNewTab: boolean }) => void;
  onSaveToEfolder: (pageNumbers: number[]) => void;
  onClose: () => void;
}

export const SavePagesModal: React.FC<SavePagesModalProps> = ({
  documentName,
  totalPages,
  currentPage,
  selectedPageNumbers,
  busy,
  error,
  onSaveAsPdf,
  onSaveToEfolder,
  onClose,
}) => {
  const initialMode: PrintPageSelectionMode =
    selectedPageNumbers.length > 0 ? "selected" : totalPages > 1 ? "custom" : "all";
  const initialRange =
    selectedPageNumbers.length > 0
      ? formatPageRangeInput(selectedPageNumbers)
      : totalPages > 1
        ? `${currentPage}-${Math.min(totalPages, currentPage)}`
        : "1";

  const [mode, setMode] = useState<PrintPageSelectionMode>(initialMode);
  const [customRange, setCustomRange] = useState(initialRange);
  const [openInNewTab, setOpenInNewTab] = useState(true);
  const customInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (initialMode === "custom") {
      window.setTimeout(() => {
        customInputRef.current?.focus();
        customInputRef.current?.select();
      }, 20);
    }
  }, [initialMode]);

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

  const suggestedName = useMemo(() => {
    if (!resolved.ok) return "";
    return buildSuggestedPagesFilename(documentName, resolved.pages, totalPages);
  }, [documentName, resolved, totalPages]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !resolved.ok) return;
    onSaveAsPdf({ pageNumbers: resolved.pages, openInNewTab });
  };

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
            <FileOutput className="w-4 h-4 text-[#c4a265] shrink-0" />
            <div className="min-w-0">
              <h2 className="font-egan-display text-sm font-bold tracking-wide truncate">
                Save Pages as New PDF
              </h2>
              <p className="text-[11px] text-[#cfc4b3] truncate">{documentName}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close Save Pages dialog"
            className="w-7 h-7 bg-[#16304a] hover:bg-[#1e3f60] border border-[#c4a265]/40 text-[#fffaf3] flex items-center justify-center cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold uppercase tracking-wider text-[#0c1f33]">
                Pages to Save
              </label>
              <span
                className={`text-xs font-semibold ${
                  resolved.ok ? "text-[#2f5d50]" : "text-[#8f3d32]"
                }`}
              >
                {resolved.ok
                  ? `Saving ${resolved.pages.length} of ${totalPages} page${
                      totalPages === 1 ? "" : "s"
                    }`
                  : "Invalid range"}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  setMode("custom");
                  window.setTimeout(() => {
                    customInputRef.current?.focus();
                    customInputRef.current?.select();
                  }, 20);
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
                onClick={() => setMode("current")}
                className={`px-3 py-2 border text-left transition cursor-pointer ${
                  mode === "current"
                    ? "bg-[#0c1f33] border-[#c4a265] text-[#fffaf3] font-semibold"
                    : "bg-[#f6f1e8] hover:bg-[#ede6d9] border-[#cfc4b3] text-[#1c1915]"
                }`}
              >
                Current Page (Page {currentPage})
              </button>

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
            </div>

            {mode === "custom" && (
              <div className="pt-1 space-y-1">
                <input
                  ref={customInputRef}
                  type="text"
                  value={customRange}
                  onChange={(e) => setCustomRange(e.target.value)}
                  placeholder={`e.g. 2-6 or 1-3, 5, 8-${Math.max(8, totalPages)}`}
                  className="w-full h-9 px-3 bg-white border border-[#c4a265] text-sm text-[#1c1915] focus:outline-none focus:ring-1 focus:ring-[#c4a265]"
                />
                {!resolved.ok ? (
                  <p className="text-[11px] font-medium text-[#8f3d32]">{resolved.error}</p>
                ) : (
                  <p className="text-[11px] text-[#6b6459]">
                    Enter page numbers or ranges separated by commas — saves directly without printing.
                  </p>
                )}
              </div>
            )}
          </div>

          {resolved.ok && suggestedName && (
            <div className="px-3 py-2 bg-[#f6f1e8] border border-[#cfc4b3] text-xs space-y-0.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#6b6459]">
                Suggested Filename
              </div>
              <div className="font-mono text-[11px] text-[#0c1f33] truncate">{suggestedName}</div>
            </div>
          )}

          <label className="flex items-center gap-2 text-xs text-[#1c1915] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={openInNewTab}
              onChange={(e) => setOpenInNewTab(e.target.checked)}
              className="accent-[#0c1f33] w-3.5 h-3.5"
            />
            <span>Open saved PDF in a new tab</span>
          </label>

          {error && (
            <div className="p-2.5 bg-[#8f3d32]/10 border border-[#8f3d32]/40 text-xs text-[#742f26]">
              {error}
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 bg-[#ede6d9] border-t border-[#cfc4b3] flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            disabled={busy || !resolved.ok}
            onClick={() => {
              if (resolved.ok) onSaveToEfolder(resolved.pages);
            }}
            className="h-9 px-3 bg-[#2f5d50] hover:bg-[#244a3f] disabled:opacity-45 border border-[#c4a265]/40 text-[#fffaf3] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            <span>Save to eFolder…</span>
          </button>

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
              disabled={busy || !resolved.ok}
              className="h-9 px-4 bg-[#0c1f33] hover:bg-[#16304a] disabled:opacity-45 border border-[#c4a265] text-[#fffaf3] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              {busy ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#c4a265]" />
                  <span>Saving…</span>
                </>
              ) : (
                <>
                  <FileOutput className="w-3.5 h-3.5 text-[#c4a265]" />
                  <span>Save as New PDF…</span>
                </>
              )}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
