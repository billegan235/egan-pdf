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
      className={`relative rounded-xl p-2 border cursor-pointer transition ${
        checked
          ? "border-indigo-400 bg-indigo-500/20"
          : "border-slate-700 bg-slate-800/50 hover:border-slate-500"
      }`}
    >
      <div
        className="w-full bg-white rounded overflow-hidden"
        style={{ aspectRatio: `${eff.widthPt} / ${eff.heightPt}` }}
      >
        <canvas ref={canvasRef} className="w-full h-full object-contain block" />
      </div>
      <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-200">
        <span>Page {index + 1}</span>
        <span
          className={`w-4 h-4 rounded flex items-center justify-center border ${
            checked
              ? "bg-indigo-500 border-indigo-400 text-white"
              : "border-slate-600 bg-slate-900"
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
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-3xl bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-indigo-400" />
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                Assemble from Another File
              </h2>
              <p className="text-xs text-slate-400">
                Pick pages from another PDF, Word doc, or photo to insert or swap.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Source Picker Bar */}
        <div className="px-5 py-3 bg-slate-950/50 border-b border-slate-800 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                onClick={handleOpenLocalSecond}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5 text-sky-400" />
                <span>Choose Local File…</span>
              </button>
              <button
                onClick={() => {
                  onClose();
                  onPickFromEncompass();
                }}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <Building2 className="w-3.5 h-3.5 text-emerald-400" />
                <span>Pick from Encompass…</span>
              </button>
            </div>
            {secondaryName && (
              <div className="flex items-center gap-3 text-xs text-slate-300">
                <span className="truncate max-w-52 font-medium">{secondaryName}</span>
                <button
                  onClick={() => setCheckedIds(new Set(secondaryPages.map((p) => p.id)))}
                  className="text-sky-400 hover:underline cursor-pointer"
                >
                  All
                </button>
                <button
                  onClick={() => setCheckedIds(new Set())}
                  className="text-slate-400 hover:underline cursor-pointer"
                >
                  None
                </button>
              </div>
            )}
          </div>

          {openTabs.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-slate-400 mr-1">
                From Open Tab:
              </span>
              {openTabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => loadFromTab(tab)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium inline-flex items-center gap-1.5 border cursor-pointer transition ${
                    secondaryName === tab.documentName
                      ? "bg-indigo-600 border-indigo-400 text-white"
                      : "bg-slate-800/80 border-slate-700 text-slate-200 hover:bg-slate-700"
                  }`}
                >
                  <FileText className="w-3 h-3 text-sky-400 shrink-0" />
                  <span className="truncate max-w-44">{tab.documentName}</span>
                  <span className="text-[10px] opacity-75">({tab.pages.length}p)</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Pages Grid */}
        <div className="flex-1 overflow-y-auto p-5">
          {secondaryPages.length === 0 ? (
            <div className="py-16 text-center space-y-2">
              <Layers className="w-10 h-10 text-slate-600 mx-auto" />
              <p className="text-sm text-slate-300">No secondary file loaded yet</p>
              <p className="text-xs text-slate-500">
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
        <div className="px-5 py-3.5 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-900">
          <span className="text-xs text-slate-400">
            {selectedPages.length} page{selectedPages.length === 1 ? "" : "s"} selected
          </span>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => commit("replace-current")}
              disabled={selectedPages.length === 0}
              className="px-3 py-1.5 rounded-lg bg-amber-600/25 hover:bg-amber-600/35 border border-amber-500/40 disabled:opacity-40 text-amber-300 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Replace Page {currentPageNumber}</span>
            </button>
            <button
              onClick={() => commit("after-current")}
              disabled={selectedPages.length === 0}
              className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Insert After Page {currentPageNumber}</span>
            </button>
            <button
              onClick={() => commit("end")}
              disabled={selectedPages.length === 0}
              className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white text-xs font-medium cursor-pointer"
            >
              Append to End
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
