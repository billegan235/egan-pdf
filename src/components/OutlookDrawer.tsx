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
import type { OpenProvenance } from "../lib/pdfSecurityScanner";

interface OutlookDrawerProps {
  status: OutlookStatus;
  hasOpenDocument: boolean;
  onStatusChange: (next: OutlookStatus) => void;
  onOpenAttachment: (file: PageSourceFileResult, provenance?: OpenProvenance) => Promise<void>;
  onInsertAttachment: (file: PageSourceFileResult, provenance?: OpenProvenance) => Promise<void>;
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
      const provenance: OpenProvenance = {
        sourceLabel: "Outlook",
        senderEmail: item.fromEmail || undefined,
        senderName: item.fromName || undefined,
      };
      if (mode === "open") {
        await onOpenAttachment(res.file, provenance);
      } else {
        await onInsertAttachment(res.file, provenance);
      }
    } finally {
      setBusyAttachmentKey(null);
    }
  };

  return (
    <aside className="w-96 shrink-0 border-l border-[#cfc4b3] bg-[#fffaf3] flex flex-col min-h-0 select-none text-[#1c1915]">
      {/* Header */}
      <div className="px-4 py-3 bg-[#0c1f33] border-b border-[#c4a265]/40 flex items-center justify-between gap-2 text-[#fffaf3]">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 bg-[#16304a] border border-[#c4a265]/45 flex items-center justify-center shrink-0">
            <Inbox className="w-4 h-4 text-[#c4a265]" />
          </div>
          <div className="min-w-0">
            <div className="font-egan-display text-xs font-semibold truncate">
              Outlook Inbox &amp; Attachments
            </div>
            <div className="text-[11px] text-[#cfc4b3] truncate">
              {status.connected ? status.email : "Microsoft 365 Work Login"}
            </div>
          </div>
        </div>
        <button
          onClick={onClose}
          className="p-1.5 text-[#cfc4b3] hover:text-[#fffaf3] hover:bg-[#16304a] cursor-pointer"
          title="Close Outlook drawer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Body */}
      {!status.connected ? (
        <div className="p-5 flex-1 overflow-y-auto space-y-4">
          <div className="bg-[#f6f1e8] border border-[#cfc4b3] p-4 space-y-3">
            <div className="flex items-start gap-2.5">
              <Mail className="w-5 h-5 text-[#85602e] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="text-xs font-semibold text-[#0c1f33]">
                  Search Emails &amp; Pull Attachments Straight Into PDFs
                </div>
                <p className="text-[11px] text-[#6b6459] leading-relaxed">
                  Find signed contracts, addendums, or borrower docs anywhere in your inbox&mdash;even
                  months back&mdash;without saving them to Downloads first. Uses your{" "}
                  <strong className="text-[#1c1915]">Egan Financial Group</strong> work login (no API
                  keys to type).
                </p>
              </div>
            </div>

            <button
              onClick={() => void handleSignIn()}
              disabled={signingIn}
              className="w-full h-10 bg-[#0c1f33] hover:bg-[#16304a] border border-[#c4a265] disabled:opacity-50 text-[#fffaf3] text-xs font-semibold flex items-center justify-center gap-2 transition cursor-pointer"
            >
              {signingIn ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Waiting for browser sign-in…</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4 text-[#c4a265]" />
                  <span>Sign in with Microsoft 365</span>
                </>
              )}
            </button>
          </div>

          {error && (
            <div className="bg-[#8f3d32]/10 border border-[#8f3d32]/40 p-3 space-y-2 text-xs text-[#8f3d32]">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-[#8f3d32] shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
              {setupHint && (
                <div className="p-2.5 bg-[#fffaf3] border border-[#cfc4b3] text-[11px] text-[#1c1915] leading-relaxed space-y-2">
                  <div>
                    <strong className="text-[#0c1f33]">One-time team setup note:</strong> {setupHint}
                  </div>
                  <a
                    href={`https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationMenuBlade/~/Authentication/appId/${encodeURIComponent(
                      showAdvanced && customClientId.trim() ? customClientId.trim() : status.clientId
                    )}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#ede6d9] hover:bg-[#dfd6c7] border border-[#cfc4b3] text-[#0c1f33] font-medium transition"
                  >
                    <span>Open Entra Authentication Settings</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}
            </div>
          )}

          {/* Optional collapsed override for custom tenant/app ID */}
          <div className="pt-2 border-t border-[#d9d0c2]">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="flex items-center gap-1.5 text-[11px] text-[#6b6459] hover:text-[#1c1915] cursor-pointer"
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
                  <label className="block text-[11px] text-[#6b6459] mb-1">Tenant ID</label>
                  <input
                    type="text"
                    value={customTenantId}
                    onChange={(e) => setCustomTenantId(e.target.value)}
                    className="w-full h-8 px-2.5 bg-[#f6f1e8] border border-[#cfc4b3] text-xs text-[#1c1915] focus:outline-none focus:border-[#0c1f33]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#6b6459] mb-1">Client / App ID</label>
                  <input
                    type="text"
                    value={customClientId}
                    onChange={(e) => setCustomClientId(e.target.value)}
                    className="w-full h-8 px-2.5 bg-[#f6f1e8] border border-[#cfc4b3] text-xs text-[#1c1915] focus:outline-none focus:border-[#0c1f33]"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Connected account bar */}
          <div className="px-4 py-2 bg-[#ede6d9] border-b border-[#cfc4b3] flex items-center justify-between gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1.5 text-[#2f5d50] font-semibold truncate">
              <span className="w-2 h-2 rounded-full bg-[#2f5d50] shrink-0" />
              <span className="truncate">{status.email}</span>
            </span>
            <button
              onClick={() => void handleSignOut()}
              className="inline-flex items-center gap-1 text-[#6b6459] hover:text-[#8f3d32] shrink-0 cursor-pointer"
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
            className="p-3 border-b border-[#cfc4b3] space-y-2 bg-[#fffaf3]"
          >
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1 min-w-0">
                <Search className="w-3.5 h-3.5 text-[#6b6459] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search borrower, contract, addendum…"
                  className="w-full h-8 pl-8 pr-2.5 bg-[#f6f1e8] border border-[#cfc4b3] text-xs text-[#1c1915] placeholder:text-[#6b6459] focus:outline-none focus:border-[#0c1f33]"
                />
              </div>
              <button
                type="submit"
                disabled={loading || !query.trim()}
                className="h-8 px-3 bg-[#0c1f33] hover:bg-[#16304a] disabled:opacity-45 text-[#fffaf3] text-xs font-medium shrink-0 cursor-pointer"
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
                    className="h-8 w-8 bg-[#ede6d9] hover:bg-[#dfd6c7] border border-[#cfc4b3] text-[#1c1915] flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
                  </button>
                  <button
                    type="button"
                    onClick={handleClearSearch}
                    disabled={loading}
                    title="Clear results"
                    className="h-8 w-8 bg-[#ede6d9] hover:bg-[#dfd6c7] border border-[#cfc4b3] text-[#1c1915] flex items-center justify-center shrink-0 cursor-pointer"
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
                    className={`px-2 py-0.5 border font-semibold cursor-pointer ${
                      !pdfsOnly
                        ? "bg-[#0c1f33] text-[#fffaf3] border-[#0c1f33]"
                        : "bg-[#f6f1e8] text-[#6b6459] border-[#cfc4b3] hover:text-[#1c1915]"
                    }`}
                  >
                    All Docs ({items.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPdfsOnly(true)}
                    className={`px-2 py-0.5 border font-semibold cursor-pointer ${
                      pdfsOnly
                        ? "bg-[#0c1f33] text-[#fffaf3] border-[#0c1f33]"
                        : "bg-[#f6f1e8] text-[#6b6459] border-[#cfc4b3] hover:text-[#1c1915]"
                    }`}
                  >
                    PDFs Only
                  </button>
                </div>
              </div>
            )}
          </form>

          {error && (
            <div className="mx-3 mt-3 p-2.5 bg-[#8f3d32]/10 border border-[#8f3d32]/40 text-xs text-[#8f3d32]">
              {error}
            </div>
          )}

          {/* Attachments List */}
          <div className="flex-1 overflow-y-auto p-3 space-y-2.5 bg-[#f6f1e8]">
            {loading ? (
              <div className="py-12 text-center space-y-2">
                <Loader2 className="w-5 h-5 text-[#a67c3d] animate-spin mx-auto" />
                <div className="text-xs text-[#6b6459]">Searching Outlook attachments…</div>
              </div>
            ) : !hasSearched ? (
              <div className="py-12 px-4 text-center space-y-2.5">
                <div className="w-9 h-9 bg-[#fffaf3] border border-[#cfc4b3] flex items-center justify-center mx-auto">
                  <Search className="w-4 h-4 text-[#85602e]" />
                </div>
                <div className="text-xs font-semibold text-[#0c1f33]">
                  On-Demand Outlook Search
                </div>
                <p className="text-[11px] text-[#6b6459] leading-relaxed">
                  Type a borrower name, contract, or addendum above and press Enter. Nothing is
                  fetched or cached until you search.
                </p>
                <button
                  type="button"
                  onClick={() => void runSearch("", true)}
                  className="text-[11px] text-[#85602e] hover:text-[#0c1f33] underline-offset-2 hover:underline cursor-pointer pt-1"
                >
                  Or load recent attachments
                </button>
              </div>
            ) : visibleItems.length === 0 ? (
              <div className="py-10 text-center space-y-1.5 text-xs text-[#6b6459]">
                <Paperclip className="w-5 h-5 text-[#85602e] mx-auto" />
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
                    className="border border-[#cfc4b3] bg-[#fffaf3] p-3 space-y-2 hover:border-[#a67c3d] transition"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div
                          className="text-xs font-semibold text-[#1c1915] truncate flex items-center gap-1.5"
                          title={item.name}
                        >
                          <Paperclip className="w-3.5 h-3.5 text-[#a67c3d] shrink-0" />
                          <span className="truncate">{item.name}</span>
                        </div>
                        <div className="text-[11px] text-[#6b6459] truncate mt-0.5" title={item.subject}>
                          {item.subject}
                        </div>
                        <div className="text-[10px] text-[#6b6459] mt-0.5 truncate">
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
                        className="flex-1 h-7 px-2.5 bg-[#0c1f33] hover:bg-[#16304a] disabled:opacity-50 text-[#fffaf3] text-[11px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        {isBusyOpen ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <FolderOpen className="w-3 h-3 text-[#c4a265]" />
                        )}
                        <span>Open</span>
                      </button>
                      {hasOpenDocument && (
                        <button
                          onClick={() => void handlePullAttachment(item, "insert")}
                          disabled={Boolean(busyAttachmentKey)}
                          className="flex-1 h-7 px-2.5 bg-[#ede6d9] hover:bg-[#dfd6c7] disabled:opacity-50 border border-[#cfc4b3] text-[#1c1915] text-[11px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer"
                        >
                          {isBusyInsert ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <FilePlus2 className="w-3 h-3 text-[#2f5d50]" />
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
