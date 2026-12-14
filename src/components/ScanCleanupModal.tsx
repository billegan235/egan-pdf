import React, { useEffect, useState } from "react";
import { Loader2, Sparkles, Trash2, X } from "lucide-react";
import type { PageRef, SourceAsset } from "../types/pdf";
import { cleanScanPages, detectBlankPages } from "../lib/pdfRender";

interface ScanCleanupModalProps {
  sources: Map<string, SourceAsset>;
  pages: PageRef[];
  selectedPageIds: Set<string>;
  onDeleteBlankPages: (ids: Set<string>) => void;
  onApplyCleanedPages: (updatedPages: PageRef[]) => void;
  onClose: () => void;
}

export const ScanCleanupModal: React.FC<ScanCleanupModalProps> = ({
  sources,
  pages,
  selectedPageIds,
  onDeleteBlankPages,
  onApplyCleanedPages,
  onClose,
}) => {
  const [tab, setTab] = useState<"blanks" | "enhance">("blanks");

  // Blank detection state
  const [scanningBlanks, setScanningBlanks] = useState(false);
  const [scanProgress, setScanProgress] = useState({ done: 0, total: pages.length });
  const [blankMatches, setBlankMatches] = useState<
    Array<{ pageId: string; pageNumber: number; inkRatio: number }>
  >([]);
  const [checkedBlanks, setCheckedBlanks] = useState<Set<string>>(new Set());

  // Enhance scan state
  const [whitenBackground, setWhitenBackground] = useState(true);
  const [sharpenContrast, setSharpenContrast] = useState(true);
  const [grayscale, setGrayscale] = useState(false);
  const [scope, setScope] = useState<"all" | "selected">(
    selectedPageIds.size > 0 ? "selected" : "all"
  );
  const [cleaning, setCleaning] = useState(false);
  const [cleanProgress, setCleanProgress] = useState({ done: 0, total: 0 });

  const runBlankScan = async () => {
    setScanningBlanks(true);
    try {
      const found = await detectBlankPages(sources, pages, (done, total) => {
        setScanProgress({ done, total });
      });
      setBlankMatches(found);
      setCheckedBlanks(new Set(found.map((b) => b.pageId)));
    } finally {
      setScanningBlanks(false);
    }
  };

  useEffect(() => {
    runBlankScan();
  }, []);

  const handleCleanScans = async () => {
    const targetIds =
      scope === "selected" && selectedPageIds.size > 0
        ? selectedPageIds
        : new Set(pages.map((p) => p.id));
    setCleaning(true);
    setCleanProgress({ done: 0, total: targetIds.size });
    try {
      const updated = await cleanScanPages(
        sources,
        pages,
        targetIds,
        { whitenBackground, sharpenContrast, grayscale },
        (done, total) => setCleanProgress({ done, total })
      );
      onApplyCleanedPages(updated);
      onClose();
    } finally {
      setCleaning(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#0c1f33]/65 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-[#fffaf3] border-2 border-[#c4a265] shadow-2xl overflow-hidden text-[#1c1915]">
        <div className="px-5 py-3.5 bg-[#0c1f33] border-b border-[#c4a265]/40 flex items-center justify-between text-[#fffaf3]">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#c4a265]" />
            <h2 className="font-egan-display text-sm font-semibold">Clean Up Doc</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 hover:bg-[#16304a] text-[#cfc4b3] hover:text-[#fffaf3] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pt-3 flex gap-2 bg-[#ede6d9] border-b border-[#cfc4b3]">
          <button
            onClick={() => setTab("blanks")}
            className={`px-3 py-2 text-xs font-semibold border-b-2 transition cursor-pointer ${
              tab === "blanks"
                ? "border-[#0c1f33] text-[#0c1f33] bg-[#fffaf3]"
                : "border-transparent text-[#6b6459] hover:text-[#1c1915]"
            }`}
          >
            Remove Blank Pages ({blankMatches.length})
          </button>
          <button
            onClick={() => setTab("enhance")}
            className={`px-3 py-2 text-xs font-semibold border-b-2 transition cursor-pointer ${
              tab === "enhance"
                ? "border-[#0c1f33] text-[#0c1f33] bg-[#fffaf3]"
                : "border-transparent text-[#6b6459] hover:text-[#1c1915]"
            }`}
          >
            Clean &amp; Brighten Pages
          </button>
        </div>

        <div className="p-5">
          {tab === "blanks" && (
            <div className="space-y-4">
              {scanningBlanks ? (
                <div className="py-8 text-center space-y-2">
                  <Loader2 className="w-6 h-6 animate-spin text-[#a67c3d] mx-auto" />
                  <p className="text-xs text-[#6b6459]">
                    Inspecting page {scanProgress.done} of {scanProgress.total}…
                  </p>
                </div>
              ) : blankMatches.length === 0 ? (
                <div className="py-8 text-center space-y-2">
                  <p className="font-egan-display text-sm font-semibold text-[#0c1f33]">No blank pages detected</p>
                  <p className="text-xs text-[#6b6459]">
                    Checked all {pages.length} pages for empty duplex scanner backs.
                  </p>
                </div>
              ) : (
                <>
                  <p className="text-xs text-[#1c1915]">
                    Found <span className="font-semibold text-[#85602e]">{blankMatches.length}</span>{" "}
                    likely blank page(s). Uncheck any page you want to keep:
                  </p>
                  <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                    {blankMatches.map((b) => (
                      <label
                        key={b.pageId}
                        className="flex items-center justify-between px-3 py-2 bg-[#f6f1e8] border border-[#cfc4b3] cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={checkedBlanks.has(b.pageId)}
                            onChange={(e) => {
                              const next = new Set(checkedBlanks);
                              if (e.target.checked) next.add(b.pageId);
                              else next.delete(b.pageId);
                              setCheckedBlanks(next);
                            }}
                            className="border-[#cfc4b3] bg-[#fffaf3] accent-[#a67c3d]"
                          />
                          <span className="text-xs font-semibold text-[#1c1915]">
                            Page {b.pageNumber}
                          </span>
                        </div>
                        <span className="text-[11px] font-mono text-[#6b6459]">
                          {(b.inkRatio * 100).toFixed(2)}% ink
                        </span>
                      </label>
                    ))}
                  </div>
                  <div className="flex justify-end gap-2 pt-2 border-t border-[#d9d0c2]">
                    <button
                      onClick={onClose}
                      className="px-3 py-1.5 bg-[#ede6d9] hover:bg-[#dfd6c7] border border-[#cfc4b3] text-[#1c1915] text-xs font-medium cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={() => {
                        onDeleteBlankPages(checkedBlanks);
                        onClose();
                      }}
                      disabled={checkedBlanks.size === 0}
                      className="px-4 py-1.5 bg-[#8f3d32] hover:bg-[#742f26] disabled:opacity-40 text-[#fffaf3] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete {checkedBlanks.size} Blank Page{checkedBlanks.size > 1 ? "s" : ""}</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {tab === "enhance" && (
            <div className="space-y-4">
              <div className="space-y-2.5">
                <label className="flex items-center gap-2 text-xs text-[#1c1915] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={whitenBackground}
                    onChange={(e) => setWhitenBackground(e.target.checked)}
                    className="border-[#cfc4b3] bg-[#f6f1e8] accent-[#a67c3d]"
                  />
                  <span>Whiten gray scanner shadows &amp; paper cast</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-[#1c1915] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sharpenContrast}
                    onChange={(e) => setSharpenContrast(e.target.checked)}
                    className="border-[#cfc4b3] bg-[#f6f1e8] accent-[#a67c3d]"
                  />
                  <span>Deepen faded text &amp; signature ink contrast</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-[#1c1915] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={grayscale}
                    onChange={(e) => setGrayscale(e.target.checked)}
                    className="border-[#cfc4b3] bg-[#f6f1e8] accent-[#a67c3d]"
                  />
                  <span>Convert to crisp black &amp; white grayscale</span>
                </label>
              </div>

              <div className="pt-1">
                <span className="block text-[11px] text-[#6b6459] mb-1.5">Apply to:</span>
                <div className="flex gap-2">
                  <button
                    onClick={() => setScope("all")}
                    className={`flex-1 py-2 text-xs font-semibold border cursor-pointer ${
                      scope === "all"
                        ? "bg-[#c4a265] border-[#a67c3d] text-[#0c1f33]"
                        : "bg-[#f6f1e8] border-[#cfc4b3] text-[#1c1915]"
                    }`}
                  >
                    All Pages ({pages.length})
                  </button>
                  <button
                    onClick={() => setScope("selected")}
                    disabled={selectedPageIds.size === 0}
                    className={`flex-1 py-2 text-xs font-semibold border cursor-pointer disabled:opacity-40 ${
                      scope === "selected"
                        ? "bg-[#c4a265] border-[#a67c3d] text-[#0c1f33]"
                        : "bg-[#f6f1e8] border-[#cfc4b3] text-[#1c1915]"
                    }`}
                  >
                    Selected Pages ({selectedPageIds.size})
                  </button>
                </div>
              </div>

              {cleaning && (
                <div className="bg-[#ede6d9] border border-[#cfc4b3] p-3 flex items-center gap-2 text-xs text-[#1c1915]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#a67c3d]" />
                  <span>
                    Cleaning page {cleanProgress.done} of {cleanProgress.total}…
                  </span>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-[#d9d0c2]">
                <button
                  onClick={onClose}
                  className="px-3 py-1.5 bg-[#ede6d9] hover:bg-[#dfd6c7] border border-[#cfc4b3] text-[#1c1915] text-xs font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={handleCleanScans}
                  disabled={cleaning}
                  className="px-4 py-1.5 bg-[#0c1f33] hover:bg-[#16304a] disabled:opacity-40 text-[#fffaf3] text-xs font-semibold cursor-pointer"
                >
                  {cleaning ? "Cleaning…" : "Clean Up Pages"}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
