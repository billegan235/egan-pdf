import React, { useEffect, useRef, useState } from "react";
import { Building2, Check, FileText, FolderOpen, Layers, Plus, RefreshCw, X } from "lucide-react";
import type { DocumentTab, PageRef, SourceAsset } from "../types/pdf";
import { createImagePageRef, getEffectivePageSize, loadPdfPages, nextId } from "../lib/pdfEngine";
import { renderBasePageToCanvas } from "../lib/pdfRender";
import { cloneTabPagesForInsert } from "../lib/tabManager";

interface MiniThumbProps {
  sources: Map<string, SourceAsset>;
  page: PageRef;
  index: number;
  checked: boolean;
  onToggle: () => void;
}

const MiniThumb: React.FC<MiniThumbProps> = ({ sources, page, index, checked, onToggle }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const eff = getEffectivePageSize(page);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    renderBasePageToCanvas(sources, page, canvas, 200).catch(() => {});
  }, [sources, page]);

  return (
    <div
      onClick={onToggle}
      className={`relative p-2 border cursor-pointer transition ${
        checked
          ? "border-[#a67c3d] bg-[#c4a265]/20"
          : "border-[#cfc4b3] bg-[#fffaf3] hover:border-[#a67c3d]"
      }`}
    >
      <div
        className="w-full bg-white border border-[#d9d0c2] overflow-hidden"
        style={{ aspectRatio: `${eff.widthPt} / ${eff.heightPt}` }}
      >
        <canvas ref={canvasRef} className="w-full h-full object-contain block" />
      </div>
      <div className="mt-1.5 flex items-center justify-between text-[11px] text-[#1c1915]">
        <span className="font-medium">Page {index + 1}</span>
        <span
          className={`w-4 h-4 flex items-center justify-center border ${
            checked
              ? "bg-[#0c1f33] border-[#0c1f33] text-[#fffaf3]"
              : "border-[#cfc4b3] bg-[#f6f1e8]"
          }`}
        >
          {checked && <Check className="w-3 h-3" />}
        </span>
      </div>
    </div>
  );
};

interface SideBySideModalProps {
  currentPageNumber: number;
  initialAsset?: SourceAsset | null;
  initialTab?: DocumentTab | null;
  openTabs?: DocumentTab[];
  onInsertPages: (
    newAssets: SourceAsset[],
    newPages: PageRef[],
    mode: "after-current" | "end" | "replace-current"
  ) => void;
  onPickFromEncompass: () => void;
  onClose: () => void;
}

export const SideBySideModal: React.FC<SideBySideModalProps> = ({
  currentPageNumber,
  initialAsset,
  initialTab,
  openTabs = [],
  onInsertPages,
  onPickFromEncompass,
  onClose,
}) => {
  const [secondarySources, setSecondarySources] = useState<Map<string, SourceAsset>>(new Map());
  const [secondaryPages, setSecondaryPages] = useState<PageRef[]>([]);
  const [secondaryName, setSecondaryName] = useState<string>("");
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());

  const loadAsset = async (asset: SourceAsset) => {
    const map = new Map<string, SourceAsset>([[asset.id, asset]]);
    const pages =
      asset.kind === "pdf"
        ? await loadPdfPages(asset.id, asset.bytes)
        : [createImagePageRef(asset.id)];
    setSecondarySources(map);
    setSecondaryPages(pages);
    setSecondaryName(asset.name);
    setCheckedIds(new Set(pages.map((p) => p.id)));
  };

  const loadFromTab = (tab: DocumentTab) => {
    const { clonedSources, clonedPages } = cloneTabPagesForInsert(tab);
    const map = new Map<string, SourceAsset>();
    for (const src of clonedSources) map.set(src.id, src);
    setSecondarySources(map);
    setSecondaryPages(clonedPages);
    setSecondaryName(tab.documentName);
    setCheckedIds(new Set(clonedPages.map((p) => p.id)));
  };

  useEffect(() => {
    if (initialAsset) {
      loadAsset(initialAsset);
    } else if (initialTab) {
      loadFromTab(initialTab);
    }
  }, [initialAsset, initialTab]);

  const handleOpenLocalSecond = async () => {
    if (!window.clearPdf) return;
    const files = await window.clearPdf.openPageSourceDialog(false);
    if (files.length === 0) return;
    const f = files[0];
    await loadAsset({
      id: nextId("src"),
      kind: f.kind,
      name: f.name,
      bytes: f.bytes,
      mimeType: f.mimeType,
    });
  };

  const selectedPages = secondaryPages.filter((p) => checkedIds.has(p.id));

  const commit = (mode: "after-current" | "end" | "replace-current") => {
    if (selectedPages.length === 0) return;
    // Clone page refs with fresh IDs so multiple inserts remain independent
    const cloned = selectedPages.map((p) => ({
      ...p,
      id: nextId("pg"),
      annotations: [...p.annotations],
    }));
    onInsertPages(Array.from(secondarySources.values()), cloned, mode);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#0c1f33]/65 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-3xl bg-[#fffaf3] border-2 border-[#c4a265] shadow-2xl overflow-hidden flex flex-col max-h-[85vh] text-[#1c1915]">
        <div className="px-5 py-3.5 bg-[#0c1f33] border-b border-[#c4a265]/40 flex items-center justify-between text-[#fffaf3]">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#c4a265]" />
            <div>
              <h2 className="font-egan-display text-sm font-semibold">
                Assemble from Another File
              </h2>
              <p className="text-xs text-[#cfc4b3]">
                Pick pages from another PDF, Word doc, or photo to insert or swap.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 hover:bg-[#16304a] text-[#cfc4b3] hover:text-[#fffaf3] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Source Picker Bar */}
        <div className="px-5 py-3 bg-[#ede6d9] border-b border-[#cfc4b3] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                onClick={handleOpenLocalSecond}
                className="px-3 py-1.5 bg-[#fffaf3] hover:bg-[#f6f1e8] border border-[#cfc4b3] text-[#1c1915] text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5 text-[#a67c3d]" />
                <span>Choose Local File…</span>
              </button>
              <button
                onClick={() => {
                  onClose();
                  onPickFromEncompass();
                }}
                className="px-3 py-1.5 bg-[#fffaf3] hover:bg-[#f6f1e8] border border-[#cfc4b3] text-[#1c1915] text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <Building2 className="w-3.5 h-3.5 text-[#2f5d50]" />
                <span>Pick from Encompass…</span>
              </button>
            </div>
            {secondaryName && (
              <div className="flex items-center gap-3 text-xs text-[#1c1915]">
                <span className="truncate max-w-52 font-semibold">{secondaryName}</span>
                <button
                  onClick={() => setCheckedIds(new Set(secondaryPages.map((p) => p.id)))}
                  className="text-[#0c1f33] font-semibold hover:underline cursor-pointer"
                >
                  All
                </button>
                <button
                  onClick={() => setCheckedIds(new Set())}
                  className="text-[#6b6459] hover:underline cursor-pointer"
                >
                  None
                </button>
              </div>
            )}
          </div>

          {openTabs.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-[#6b6459] mr-1">
                From Open Tab:
              </span>
              {openTabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => loadFromTab(tab)}
                  className={`px-2.5 py-1 text-[11px] font-medium inline-flex items-center gap-1.5 border cursor-pointer transition ${
                    secondaryName === tab.documentName
                      ? "bg-[#0c1f33] border-[#c4a265] text-[#fffaf3]"
                      : "bg-[#fffaf3] border-[#cfc4b3] text-[#1c1915] hover:bg-[#f6f1e8]"
                  }`}
                >
                  <FileText className="w-3 h-3 text-[#a67c3d] shrink-0" />
                  <span className="truncate max-w-44">{tab.documentName}</span>
                  <span className="text-[10px] opacity-75">({tab.pages.length}p)</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Pages Grid */}
        <div className="flex-1 overflow-y-auto p-5 bg-[#f6f1e8]">
          {secondaryPages.length === 0 ? (
            <div className="py-16 text-center space-y-2">
              <Layers className="w-10 h-10 text-[#a67c3d] mx-auto" />
              <p className="font-egan-display text-sm font-semibold text-[#0c1f33]">No secondary file loaded yet</p>
              <p className="text-xs text-[#6b6459]">
                Choose a local PDF/image or pull an attachment from Encompass eFolder.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
              {secondaryPages.map((p, idx) => (
                <MiniThumb
                  key={p.id}
                  sources={secondarySources}
                  page={p}
                  index={idx}
                  checked={checkedIds.has(p.id)}
                  onToggle={() => {
                    const next = new Set(checkedIds);
                    if (next.has(p.id)) next.delete(p.id);
                    else next.add(p.id);
                    setCheckedIds(next);
                  }}
                />
              ))}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-[#cfc4b3] flex flex-wrap items-center justify-between gap-2 bg-[#ede6d9]">
          <span className="text-xs text-[#6b6459]">
            {selectedPages.length} page{selectedPages.length === 1 ? "" : "s"} selected
          </span>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => commit("replace-current")}
              disabled={selectedPages.length === 0}
              className="px-3 py-1.5 bg-[#a67c3d] hover:bg-[#85602e] disabled:opacity-40 text-[#fffaf3] text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Replace Page {currentPageNumber}</span>
            </button>
            <button
              onClick={() => commit("after-current")}
              disabled={selectedPages.length === 0}
              className="px-3 py-1.5 bg-[#0c1f33] hover:bg-[#16304a] disabled:opacity-40 text-[#fffaf3] text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-[#c4a265]" />
              <span>Insert After Page {currentPageNumber}</span>
            </button>
            <button
              onClick={() => commit("end")}
              disabled={selectedPages.length === 0}
              className="px-3 py-1.5 bg-[#2f5d50] hover:bg-[#244a3f] disabled:opacity-40 text-[#fffaf3] text-xs font-semibold cursor-pointer"
            >
              Append to End
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
