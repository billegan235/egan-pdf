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
    color: "bg-rose-500/20 text-rose-300 border-rose-500/40",
  },
  missing_initial: {
    label: "Missing Initial",
    color: "bg-amber-500/20 text-amber-300 border-amber-500/40",
  },
  missing_date: {
    label: "Missing Date",
    color: "bg-sky-500/20 text-sky-300 border-sky-500/40",
  },
  incomplete_field: {
    label: "Blank Field",
    color: "bg-violet-500/20 text-violet-300 border-violet-500/40",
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
    <div className="fixed bottom-4 right-4 z-40 w-[390px] max-w-[calc(100vw-24px)] rounded-2xl border border-slate-700/90 bg-slate-900/95 backdrop-blur-md shadow-2xl shadow-black/75 overflow-hidden">
      {/* Header */}
      <div className="px-4 py-2.5 bg-slate-950/70 border-b border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {loading ? (
            <Loader2 className="w-4 h-4 text-sky-400 animate-spin shrink-0" />
          ) : result?.ok && result.clean ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
          )}
          <span className="text-xs font-semibold text-slate-100 truncate">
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
            className="p-1 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-pointer"
          >
            {collapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
          <button
            onClick={onClose}
            title="Close checklist"
            className="p-1 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="p-3.5 space-y-3 max-h-[55vh] flex flex-col">
          {loading ? (
            <div className="py-6 text-center space-y-1.5">
              <div className="text-xs text-slate-200 font-medium">
                Scanning every page with Gemini…
              </div>
              <div className="text-[11px] text-slate-400">
                Checking signature lines, initials, and date boxes.
              </div>
            </div>
          ) : result && !result.ok ? (
            <div className="text-xs text-rose-300 bg-rose-950/60 border border-rose-500/30 rounded-lg p-3">
              {result.error || result.summary}
            </div>
          ) : result ? (
            <>
              <div className="text-[11px] text-slate-300 leading-relaxed">{result.summary}</div>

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
                      className={`px-2 py-0.5 rounded-md text-[10px] font-medium transition cursor-pointer ${
                        filter === key
                          ? "bg-sky-600 text-white"
                          : "bg-slate-800 text-slate-300 hover:bg-slate-700"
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
                      className={`rounded-xl border p-2.5 transition ${
                        isActive
                          ? "bg-sky-950/50 border-sky-500/60"
                          : "bg-slate-950/70 border-slate-800 hover:border-slate-700"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] font-semibold text-slate-100 shrink-0">
                            Page {item.pageNumber}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded border text-[10px] font-medium truncate ${badge.color}`}
                          >
                            {badge.label}
                          </span>
                        </div>
                        <button
                          onClick={() => {
                            setActiveIdx(idx);
                            onJumpToPage(item.pageNumber);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-600/25 hover:bg-sky-600 text-sky-300 hover:text-white text-[10px] font-medium shrink-0 transition cursor-pointer"
                        >
                          <span>Jump</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>
                      <div className="mt-1.5 text-[11px] text-slate-200 leading-snug">
                        <span className="font-semibold text-slate-100">{item.party}:</span>{" "}
                        {item.detail}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="pt-1 border-t border-slate-800 flex items-center justify-between gap-2 text-[10px] text-slate-400">
                <span>Audited {result.totalPagesAudited} page(s)</span>
                <button
                  onClick={onRerunThorough}
                  className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300 font-medium cursor-pointer"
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
