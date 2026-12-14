import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  RefreshCw,
  X,
} from "lucide-react";
import type { AiAuditIssueType, AiAuditResult } from "../../electron/types";

interface SignatureAuditPanelProps {
  loading: boolean;
  result: AiAuditResult | null;
  onJumpToPage: (pageNumber: number) => void;
  onRerunThorough: () => void;
  onClose: () => void;
}

const ISSUE_LABELS: Record<AiAuditIssueType, { label: string; color: string }> = {
  missing_signature: {
    label: "Missing Signature",
    color: "bg-[#8f3d32]/15 text-[#8f3d32] border-[#8f3d32]/40",
  },
  missing_initial: {
    label: "Missing Initial",
    color: "bg-[#c4a265]/25 text-[#85602e] border-[#a67c3d]/45",
  },
  missing_date: {
    label: "Missing Date",
    color: "bg-[#0c1f33]/10 text-[#0c1f33] border-[#0c1f33]/30",
  },
  incomplete_field: {
    label: "Blank Field",
    color: "bg-[#6b6459]/15 text-[#1c1915] border-[#cfc4b3]",
  },
};

export const SignatureAuditPanel: React.FC<SignatureAuditPanelProps> = ({
  loading,
  result,
  onJumpToPage,
  onRerunThorough,
  onClose,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [filter, setFilter] = useState<"all" | AiAuditIssueType>("all");
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  const filteredFindings = useMemo(() => {
    if (!result) return [];
    if (filter === "all") return result.findings;
    return result.findings.filter((f) => f.issueType === filter);
  }, [result, filter]);

  if (!loading && !result) return null;

  return (
    <div className="fixed bottom-4 right-4 z-40 w-[390px] max-w-[calc(100vw-24px)] border-2 border-[#c4a265] bg-[#fffaf3] text-[#1c1915] shadow-2xl overflow-hidden">
      {/* Header */}
      <div className="px-4 py-2.5 bg-[#0c1f33] border-b border-[#c4a265]/40 flex items-center justify-between gap-2 text-[#fffaf3]">
        <div className="flex items-center gap-2 min-w-0">
          {loading ? (
            <Loader2 className="w-4 h-4 text-[#c4a265] animate-spin shrink-0" />
          ) : result?.ok && result.clean ? (
            <CheckCircle2 className="w-4 h-4 text-[#84b8a8] shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-[#c4a265] shrink-0" />
          )}
          <span className="font-egan-display text-xs font-semibold truncate">
            {loading
              ? "Auditing Signatures & Initials…"
              : result?.ok
                ? result.clean
                  ? "All Clear — Signatures Complete"
                  : `${result.findings.length} Item${result.findings.length === 1 ? "" : "s"} to Check`
                : "Audit Notice"}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={() => setCollapsed((v) => !v)}
            title={collapsed ? "Expand checklist" : "Minimize checklist"}
            className="p-1 text-[#cfc4b3] hover:text-[#fffaf3] hover:bg-[#16304a] cursor-pointer"
          >
            {collapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
          <button
            onClick={onClose}
            title="Close checklist"
            className="p-1 text-[#cfc4b3] hover:text-[#fffaf3] hover:bg-[#16304a] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="p-3.5 space-y-3 max-h-[55vh] flex flex-col">
          {loading ? (
            <div className="py-6 text-center space-y-1.5">
              <div className="text-xs text-[#1c1915] font-semibold">
                Scanning every page with Gemini…
              </div>
              <div className="text-[11px] text-[#6b6459]">
                Checking signature lines, initials, and date boxes.
              </div>
            </div>
          ) : result && !result.ok ? (
            <div className="text-xs text-[#8f3d32] bg-[#8f3d32]/10 border border-[#8f3d32]/40 p-3">
              {result.error || result.summary}
            </div>
          ) : result ? (
            <>
              <div className="text-[11px] text-[#6b6459] leading-relaxed">{result.summary}</div>

              {result.findings.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      ["all", "All"],
                      ["missing_signature", "Signatures"],
                      ["missing_initial", "Initials"],
                      ["missing_date", "Dates"],
                      ["incomplete_field", "Fields"],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      onClick={() => setFilter(key)}
                      className={`px-2 py-0.5 text-[10px] font-semibold border transition cursor-pointer ${
                        filter === key
                          ? "bg-[#0c1f33] border-[#0c1f33] text-[#fffaf3]"
                          : "bg-[#f6f1e8] border-[#cfc4b3] text-[#6b6459] hover:text-[#1c1915]"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex-1 overflow-y-auto space-y-2 pr-0.5">
                {filteredFindings.map((item, idx) => {
                  const badge = ISSUE_LABELS[item.issueType];
                  const isActive = activeIdx === idx;
                  return (
                    <div
                      key={`${item.pageNumber}-${item.issueType}-${idx}`}
                      className={`border p-2.5 transition ${
                        isActive
                          ? "bg-[#ede6d9] border-[#a67c3d]"
                          : "bg-[#f6f1e8] border-[#cfc4b3] hover:border-[#a67c3d]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="px-1.5 py-0.5 bg-[#0c1f33] text-[10px] font-semibold text-[#fffaf3] shrink-0">
                            Page {item.pageNumber}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 border text-[10px] font-semibold truncate ${badge.color}`}
                          >
                            {badge.label}
                          </span>
                        </div>
                        <button
                          onClick={() => {
                            setActiveIdx(idx);
                            onJumpToPage(item.pageNumber);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#c4a265] hover:bg-[#d1b277] text-[#0c1f33] text-[10px] font-bold shrink-0 transition cursor-pointer"
                        >
                          <span>Jump</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>
                      <div className="mt-1.5 text-[11px] text-[#1c1915] leading-snug">
                        <span className="font-semibold text-[#0c1f33]">{item.party}:</span>{" "}
                        {item.detail}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="pt-1.5 border-t border-[#d9d0c2] flex items-center justify-between gap-2 text-[10px] text-[#6b6459]">
                <span>Audited {result.totalPagesAudited} page(s)</span>
                <button
                  onClick={onRerunThorough}
                  className="inline-flex items-center gap-1 text-[#85602e] hover:text-[#0c1f33] font-semibold cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Thorough Re-Check</span>
                </button>
              </div>
            </>
          ) : null}
        </div>
      )}
    </div>
  );
};
