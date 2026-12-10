import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FilePlus2,
  FolderOpen,
  Inbox,
  Loader2,
  LogOut,
  Mail,
  Paperclip,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import type { OutlookAttachmentItem, OutlookStatus, PageSourceFileResult } from "../../electron/types";

interface OutlookDrawerProps {
  status: OutlookStatus;
  hasOpenDocument: boolean;
  onStatusChange: (next: OutlookStatus) => void;
  onOpenAttachment: (file: PageSourceFileResult) => Promise<void>;
  onInsertAttachment: (file: PageSourceFileResult) => Promise<void>;
  onClose: () => void;
}

function formatBytes(bytes: number): string {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatMailDate(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export const OutlookDrawer: React.FC<OutlookDrawerProps> = ({
  status,
  hasOpenDocument,
  onStatusChange,
  onOpenAttachment,
  onInsertAttachment,
  onClose,
}) => {
  const [query, setQuery] = useState("");
  const [pdfsOnly, setPdfsOnly] = useState(false);
  const [items, setItems] = useState<OutlookAttachmentItem[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [lastSearchedQuery, setLastSearchedQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [busyAttachmentKey, setBusyAttachmentKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [setupHint, setSetupHint] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [showAdvanced, setShowAdvanced] = useState(false);
  const [customTenantId, setCustomTenantId] = useState(status.tenantId);
  const [customClientId, setCustomClientId] = useState(status.clientId);

  const runSearch = useCallback(
    async (searchText: string, allowEmptyBrowse = false) => {
      if (!window.clearPdf?.outlook || !status.connected) return;
      const trimmed = searchText.trim();
      if (!trimmed && !allowEmptyBrowse) {
        searchInputRef.current?.focus();
        return;
      }
      setLoading(true);
      setError(null);
      setHasSearched(true);
      setLastSearchedQuery(trimmed);
      try {
        const res = await window.clearPdf.outlook.searchAttachments(trimmed);
        if (!res.ok) {
          setError(res.error || "Could not search Outlook attachments.");
          setItems([]);
          return;
        }
        setItems(res.items);
      } finally {
        setLoading(false);
      }
    },
    [status.connected]
  );

  // Strictly on-demand: focus the search box when connected without fetching mail automatically
  useEffect(() => {
    if (status.connected) {
      searchInputRef.current?.focus();
    }
  }, [status.connected]);

  const visibleItems = useMemo(() => {
    if (!pdfsOnly) return items;
    return items.filter(
      (item) =>
        item.name.toLowerCase().endsWith(".pdf") ||
        item.contentType.toLowerCase() === "application/pdf"
    );
  }, [items, pdfsOnly]);

  const handleSignIn = async () => {
    if (!window.clearPdf?.outlook) return;
    setSigningIn(true);
    setError(null);
    setSetupHint(null);
    try {
      const overrides = showAdvanced
        ? {
            tenantId: customTenantId.trim(),
            clientId: customClientId.trim(),
          }
        : undefined;
      const res = await window.clearPdf.outlook.signIn(overrides);
      if (!res.ok || !res.status) {
        setError(res.error || "Microsoft sign-in failed.");
        setSetupHint(res.setupHint || null);
        return;
      }
      onStatusChange(res.status);
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    if (!window.clearPdf?.outlook) return;
    const next = await window.clearPdf.outlook.signOut();
    onStatusChange(next);
    setQuery("");
    setItems([]);
    setHasSearched(false);
    setLastSearchedQuery("");
    setError(null);
    setSetupHint(null);
  };

  const handleClearSearch = () => {
    setQuery("");
    setItems([]);
    setHasSearched(false);
    setLastSearchedQuery("");
    setError(null);
    searchInputRef.current?.focus();
  };

  const handlePullAttachment = async (
    item: OutlookAttachmentItem,
    mode: "open" | "insert"
  ) => {
    if (!window.clearPdf?.outlook) return;
    const key = `${item.messageId}:${item.attachmentId}:${mode}`;
    setBusyAttachmentKey(key);
    setError(null);
    try {
      const res = await window.clearPdf.outlook.downloadAttachment(
        item.messageId,
        item.attachmentId,
        item.name
      );
      if (!res.ok || !res.file) {
        setError(res.error || `Could not download ${item.name}.`);
        return;
      }
      if (mode === "open") {
        await onOpenAttachment(res.file);
      } else {
        await onInsertAttachment(res.file);
      }
    } finally {
      setBusyAttachmentKey(null);
    }
  };

  return (
    <aside className="w-96 shrink-0 border-l border-slate-800 bg-slate-900/95 flex flex-col min-h-0 select-none">
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-sky-500/15 border border-sky-500/30 flex items-center justify-center shrink-0">
            <Inbox className="w-4 h-4 text-sky-400" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-100 truncate">
              Outlook Inbox &amp; Attachments
            </div>
            <div className="text-[11px] text-slate-400 truncate">
              {status.connected ? status.email : "Microsoft 365 Work Login"}
            </div>
          </div>
        </div>
        <button
          onClick={onClose}
          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-pointer"
          title="Close Outlook drawer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Body */}
      {!status.connected ? (
        <div className="p-5 flex-1 overflow-y-auto space-y-4">
          <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-4 space-y-3">
            <div className="flex items-start gap-2.5">
              <Mail className="w-5 h-5 text-sky-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="text-xs font-semibold text-slate-100">
                  Search Emails &amp; Pull Attachments Straight Into PDFs
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Find signed contracts, addendums, or borrower docs anywhere in your inbox—even
                  months back—without saving them to Downloads first. Uses your{" "}
                  <strong className="text-slate-200">Egan Financial Group</strong> work login (no API
                  keys to type).
                </p>
              </div>
            </div>

            <button
              onClick={() => void handleSignIn()}
              disabled={signingIn}
              className="w-full h-10 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-2 transition cursor-pointer"
            >
              {signingIn ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Waiting for browser sign-in…</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4" />
                  <span>Sign in with Microsoft 365</span>
                </>
              )}
            </button>
          </div>

          {error && (
            <div className="rounded-xl bg-rose-950/60 border border-rose-500/40 p-3 space-y-2 text-xs text-rose-200">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
              {setupHint && (
                <div className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-700 text-[11px] text-slate-300 leading-relaxed space-y-2">
                  <div>
                    <strong className="text-sky-300">One-time team setup note:</strong> {setupHint}
                  </div>
                  <a
                    href={`https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationMenuBlade/~/Authentication/appId/${encodeURIComponent(
                      showAdvanced && customClientId.trim() ? customClientId.trim() : status.clientId
                    )}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-sky-600/20 hover:bg-sky-600/35 border border-sky-500/40 text-sky-300 font-medium transition"
                  >
                    <span>Open Entra Authentication Settings</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}
            </div>
          )}

          {/* Optional collapsed override for custom tenant/app ID */}
          <div className="pt-2 border-t border-slate-800/80">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="flex items-center gap-1.5 text-[11px] text-slate-400 hover:text-slate-200 cursor-pointer"
            >
              {showAdvanced ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
              <span>Advanced Entra App ID (Admin Only)</span>
            </button>

            {showAdvanced && (
              <div className="mt-3 space-y-2.5 text-xs">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Tenant ID</label>
                  <input
                    type="text"
                    value={customTenantId}
                    onChange={(e) => setCustomTenantId(e.target.value)}
                    className="w-full h-8 px-2.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-200 focus:outline-none focus:border-sky-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Client / App ID</label>
                  <input
                    type="text"
                    value={customClientId}
                    onChange={(e) => setCustomClientId(e.target.value)}
                    className="w-full h-8 px-2.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-200 focus:outline-none focus:border-sky-500"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Connected account bar */}
          <div className="px-4 py-2 bg-slate-950/60 border-b border-slate-800 flex items-center justify-between gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1.5 text-emerald-300 font-medium truncate">
              <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
              <span className="truncate">{status.email}</span>
            </span>
            <button
              onClick={() => void handleSignOut()}
              className="inline-flex items-center gap-1 text-slate-400 hover:text-rose-300 shrink-0 cursor-pointer"
              title="Disconnect Microsoft 365 account"
            >
              <LogOut className="w-3 h-3" />
              <span>Sign Out</span>
            </button>
          </div>

          {/* Search box */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runSearch(query);
            }}
            className="p-3 border-b border-slate-800 space-y-2"
          >
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1 min-w-0">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search borrower, contract, addendum…"
                  className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                />
              </div>
              <button
                type="submit"
                disabled={loading || !query.trim()}
                className="h-8 px-3 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-45 text-white text-xs font-medium shrink-0 cursor-pointer"
              >
                Search
              </button>
              {hasSearched && (
                <>
                  <button
                    type="button"
                    onClick={() => void runSearch(lastSearchedQuery, lastSearchedQuery === "")}
                    disabled={loading}
                    title="Refresh results"
                    className="h-8 w-8 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
                  </button>
                  <button
                    type="button"
                    onClick={handleClearSearch}
                    disabled={loading}
                    title="Clear results"
                    className="h-8 w-8 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>

            {hasSearched && (
              <div className="flex items-center justify-between text-[11px]">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setPdfsOnly(false)}
                    className={`px-2 py-0.5 rounded-md font-medium cursor-pointer ${
                      !pdfsOnly
                        ? "bg-sky-600/25 text-sky-300 border border-sky-500/40"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    All Docs ({items.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPdfsOnly(true)}
                    className={`px-2 py-0.5 rounded-md font-medium cursor-pointer ${
                      pdfsOnly
                        ? "bg-sky-600/25 text-sky-300 border border-sky-500/40"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    PDFs Only
                  </button>
                </div>
              </div>
            )}
          </form>

          {error && (
            <div className="mx-3 mt-3 p-2.5 rounded-lg bg-rose-950/60 border border-rose-500/40 text-xs text-rose-200">
              {error}
            </div>
          )}

          {/* Attachments List */}
          <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
            {loading ? (
              <div className="py-12 text-center space-y-2">
                <Loader2 className="w-5 h-5 text-sky-400 animate-spin mx-auto" />
                <div className="text-xs text-slate-400">Searching Outlook attachments…</div>
              </div>
            ) : !hasSearched ? (
              <div className="py-12 px-4 text-center space-y-2.5">
                <div className="w-9 h-9 rounded-xl bg-slate-800/80 border border-slate-700 flex items-center justify-center mx-auto">
                  <Search className="w-4 h-4 text-sky-400" />
                </div>
                <div className="text-xs font-semibold text-slate-200">
                  On-Demand Outlook Search
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Type a borrower name, contract, or addendum above and press Enter. Nothing is
                  fetched or cached until you search.
                </p>
                <button
                  type="button"
                  onClick={() => void runSearch("", true)}
                  className="text-[11px] text-slate-400 hover:text-sky-300 underline-offset-2 hover:underline cursor-pointer pt-1"
                >
                  Or load recent attachments
                </button>
              </div>
            ) : visibleItems.length === 0 ? (
              <div className="py-10 text-center space-y-1.5 text-xs text-slate-400">
                <Paperclip className="w-5 h-5 text-slate-500 mx-auto" />
                <div>No matching attachments found.</div>
              </div>
            ) : (
              visibleItems.map((item) => {
                const openKey = `${item.messageId}:${item.attachmentId}:open`;
                const insertKey = `${item.messageId}:${item.attachmentId}:insert`;
                const isBusyOpen = busyAttachmentKey === openKey;
                const isBusyInsert = busyAttachmentKey === insertKey;
                return (
                  <div
                    key={`${item.messageId}-${item.attachmentId}`}
                    className="rounded-xl border border-slate-800 bg-slate-950/80 p-3 space-y-2 hover:border-slate-700 transition"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div
                          className="text-xs font-semibold text-slate-100 truncate flex items-center gap-1.5"
                          title={item.name}
                        >
                          <Paperclip className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                          <span className="truncate">{item.name}</span>
                        </div>
                        <div className="text-[11px] text-slate-300 truncate mt-0.5" title={item.subject}>
                          {item.subject}
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5 truncate">
                          {item.fromName}
                          {item.receivedDateTime ? ` · ${formatMailDate(item.receivedDateTime)}` : ""}
                          {item.sizeBytes ? ` · ${formatBytes(item.sizeBytes)}` : ""}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 pt-0.5">
                      <button
                        onClick={() => void handlePullAttachment(item, "open")}
                        disabled={Boolean(busyAttachmentKey)}
                        title="Download and open in a new tab"
                        className="flex-1 h-7 px-2.5 rounded-lg bg-sky-600/90 hover:bg-sky-500 disabled:opacity-50 text-white text-[11px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        {isBusyOpen ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <FolderOpen className="w-3 h-3" />
                        )}
                        <span>Open</span>
                      </button>
                      {hasOpenDocument && (
                        <button
                          onClick={() => void handlePullAttachment(item, "insert")}
                          disabled={Boolean(busyAttachmentKey)}
                          className="flex-1 h-7 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 border border-slate-700 text-slate-100 text-[11px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer"
                        >
                          {isBusyInsert ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <FilePlus2 className="w-3 h-3 text-emerald-400" />
                          )}
                          <span>+ Insert Here</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </>
      )}
    </aside>
  );
};
