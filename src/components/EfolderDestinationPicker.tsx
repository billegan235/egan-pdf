import React, { useMemo, useState } from "react";
import { Check, FolderPlus, Inbox, Loader2, Search } from "lucide-react";
import type { EncompassDocument } from "../../electron/types";
import {
  countPlaceholderBuckets,
  sortAndFilterDocuments,
  type EfolderPlaceholderFilter,
} from "../lib/efolderHelpers";

export type EfolderDestMode = "unassigned" | "existing" | "new";

interface EfolderDestinationPickerProps {
  documents: EncompassDocument[];
  loadingDocuments: boolean;
  destMode: EfolderDestMode;
  targetDocId: string;
  newDocName: string;
  onChangeDestMode: (mode: EfolderDestMode) => void;
  onChangeTargetDocId: (id: string) => void;
  onChangeNewDocName: (name: string) => void;
  compact?: boolean;
}

export const EfolderDestinationPicker: React.FC<EfolderDestinationPickerProps> = ({
  documents,
  loadingDocuments,
  destMode,
  targetDocId,
  newDocName,
  onChangeDestMode,
  onChangeTargetDocId,
  onChangeNewDocName,
  compact = false,
}) => {
  const [docQuery, setDocQuery] = useState("");
  const [docFilter, setDocFilter] = useState<EfolderPlaceholderFilter>("all");

  const counts = useMemo(() => countPlaceholderBuckets(documents), [documents]);
  const visibleDocs = useMemo(
    () => sortAndFilterDocuments(documents, docQuery, docFilter),
    [documents, docQuery, docFilter]
  );

  return (
    <div className="space-y-2.5 text-[#1c1915]">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#85602e]">
          Where to Save in eFolder
        </span>
        {documents.length > 0 && (
          <span className="text-[11px] text-[#6b6459]">
            {documents.length} document placeholder{documents.length === 1 ? "" : "s"}
          </span>
        )}
      </div>

      {/* Option 1: Unassigned Files */}
      <button
        type="button"
        onClick={() => onChangeDestMode("unassigned")}
        className={`w-full text-left p-2.5 border transition flex items-start gap-2.5 cursor-pointer ${
          destMode === "unassigned"
            ? "bg-[#2f5d50]/10 border-[#2f5d50] text-[#1c1915]"
            : "bg-[#f6f1e8] hover:bg-[#ede6d9] border-[#cfc4b3] text-[#1c1915]"
        }`}
      >
        <div
          className={`w-4 h-4 rounded-full border mt-0.5 flex items-center justify-center shrink-0 ${
            destMode === "unassigned"
              ? "border-[#2f5d50] bg-[#2f5d50] text-[#fffaf3]"
              : "border-[#cfc4b3]"
          }`}
        >
          {destMode === "unassigned" && <Check className="w-2.5 h-2.5 stroke-[3]" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold">
            <Inbox className="w-3.5 h-3.5 text-[#a67c3d] shrink-0" />
            <span>Unassigned Files</span>
          </div>
          <p className="text-[11px] text-[#6b6459] mt-0.5">
            Drop directly into eFolder Unassigned tray so anyone can file or review later.
          </p>
        </div>
      </button>

      {/* Option 2: All Document Placeholders */}
      <div
        className={`border transition overflow-hidden ${
          destMode === "existing"
            ? "bg-[#fffaf3] border-[#0c1f33]"
            : "bg-[#f6f1e8] border-[#cfc4b3]"
        }`}
      >
        <button
          type="button"
          onClick={() => onChangeDestMode("existing")}
          className="w-full text-left px-2.5 py-2 flex items-center justify-between gap-2 cursor-pointer"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                destMode === "existing"
                  ? "border-[#0c1f33] bg-[#0c1f33] text-[#fffaf3]"
                  : "border-[#cfc4b3]"
              }`}
            >
              {destMode === "existing" && <Check className="w-2.5 h-2.5 stroke-[3]" />}
            </div>
            <span className="text-xs font-semibold text-[#0c1f33]">
              Document Placeholders ({counts.all})
            </span>
          </div>
          {loadingDocuments && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#a67c3d] shrink-0" />}
        </button>

        <div className="px-2.5 pb-2.5 space-y-2 border-t border-[#d9d0c2] pt-2">
          {/* Search + Empty / All / Has Files filters */}
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="relative flex-1 min-w-[140px]">
              <Search className="w-3 h-3 text-[#6b6459] absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={docQuery}
                onChange={(e) => setDocQuery(e.target.value)}
                placeholder="Filter document placeholders…"
                className="w-full pl-6 pr-2 py-1 bg-[#fffaf3] border border-[#cfc4b3] text-[11px] text-[#1c1915] placeholder:text-[#6b6459] focus:outline-none focus:border-[#0c1f33]"
              />
            </div>
            <div className="flex items-center gap-1">
              {(
                [
                  { id: "all", label: `All (${counts.all})` },
                  { id: "empty", label: `Empty (${counts.empty})` },
                  { id: "populated", label: `Has Files (${counts.populated})` },
                ] as const
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setDocFilter(pill.id)}
                  className={`px-2 py-0.5 text-[10px] font-semibold border transition cursor-pointer ${
                    docFilter === pill.id
                      ? "bg-[#0c1f33] border-[#0c1f33] text-[#fffaf3]"
                      : "bg-[#fffaf3] hover:bg-[#ede6d9] border-[#cfc4b3] text-[#6b6459]"
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>

          {/* Scrollable list of placeholders */}
          {loadingDocuments ? (
            <div className="py-5 text-center text-[11px] text-[#6b6459] flex items-center justify-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#a67c3d]" />
              <span>Loading document placeholders…</span>
            </div>
          ) : documents.length === 0 ? (
            <div className="py-4 text-center text-[11px] text-[#6b6459]">
              No document placeholders found on this loan. Use Unassigned Files or create a new placeholder below.
            </div>
          ) : visibleDocs.length === 0 ? (
            <div className="py-4 text-center text-[11px] text-[#6b6459]">
              No placeholders match &ldquo;{docQuery}&rdquo;.
            </div>
          ) : (
            <div
              className={`${
                compact ? "max-h-40" : "max-h-52"
              } overflow-y-auto space-y-1 pr-1`}
            >
              {visibleDocs.map((doc) => {
                const count = doc.attachmentCount ?? doc.attachments?.length ?? 0;
                const isSelected = destMode === "existing" && targetDocId === doc.id;
                const meta = [doc.applicationName, doc.status].filter(Boolean).join(" · ");
                return (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => {
                      onChangeDestMode("existing");
                      onChangeTargetDocId(doc.id);
                    }}
                    className={`w-full text-left px-2.5 py-1.5 border transition flex items-center justify-between gap-2 cursor-pointer ${
                      isSelected
                        ? "bg-[#c4a265]/25 border-[#a67c3d] text-[#0c1f33]"
                        : "bg-[#fffaf3] hover:bg-[#ede6d9] border-[#cfc4b3] text-[#1c1915]"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold truncate" title={doc.title}>
                        {doc.title}
                      </div>
                      {meta && (
                        <div className="text-[10px] text-[#6b6459] truncate">{meta}</div>
                      )}
                    </div>
                    <span
                      className={`shrink-0 px-1.5 py-0.5 text-[10px] font-medium border ${
                        count === 0
                          ? "bg-[#c4a265]/20 text-[#85602e] border-[#c4a265]/50"
                          : "bg-[#ede6d9] text-[#6b6459] border-[#cfc4b3]"
                      }`}
                    >
                      {count === 0 ? "Empty" : `${count} file${count === 1 ? "" : "s"}`}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Option 3: Create New Document Placeholder */}
      <div
        className={`border transition p-2.5 space-y-2 ${
          destMode === "new"
            ? "bg-[#fffaf3] border-[#0c1f33]"
            : "bg-[#f6f1e8] border-[#cfc4b3]"
        }`}
      >
        <button
          type="button"
          onClick={() => onChangeDestMode("new")}
          className="w-full text-left flex items-center gap-2.5 cursor-pointer"
        >
          <div
            className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
              destMode === "new"
                ? "border-[#0c1f33] bg-[#0c1f33] text-[#fffaf3]"
                : "border-[#cfc4b3]"
            }`}
          >
            {destMode === "new" && <Check className="w-2.5 h-2.5 stroke-[3]" />}
          </div>
          <FolderPlus className="w-3.5 h-3.5 text-[#a67c3d] shrink-0" />
          <span className="text-xs font-semibold text-[#0c1f33]">
            Create New Document Placeholder
          </span>
        </button>

        {destMode === "new" && (
          <input
            type="text"
            autoFocus
            value={newDocName}
            onChange={(e) => onChangeNewDocName(e.target.value)}
            placeholder="e.g. Closing Package"
            className="w-full px-2.5 py-1.5 bg-[#f6f1e8] border border-[#cfc4b3] text-xs text-[#1c1915] focus:outline-none focus:border-[#0c1f33]"
          />
        )}
      </div>
    </div>
  );
};
