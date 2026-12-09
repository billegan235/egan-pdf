import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ChevronLeft,
  FileText,
  FolderOpen,
  KeyRound,
  Layers,
  Loader2,
  Search,
  Upload,
  X,
} from "lucide-react";
import type {
  EncompassAttachment,
  EncompassDocument,
  EncompassLoanSummary,
} from "../../electron/types";
import type { ActiveLoanContext } from "../types/pdf";

interface EncompassDrawerProps {
  initialTab: "browse" | "save" | "settings";
  hasOpenDocument: boolean;
  documentName: string;
  activeLoan: ActiveLoanContext | null;
  pendingCompressedUploadBytes?: Uint8Array | null;
  onStatusChange: (connected: boolean) => void;
  onOpenAttachment: (
    bytes: Uint8Array,
    filename: string,
    loanCtx: ActiveLoanContext
  ) => Promise<void>;
  onAssembleAttachment: (bytes: Uint8Array, filename: string) => void;
  onBuildUploadBytes: (compressUnder10Mb: boolean) => Promise<Uint8Array>;
  onClose: () => void;
}

function formatSize(bytes?: number): string {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const EncompassDrawer: React.FC<EncompassDrawerProps> = ({
  initialTab,
  hasOpenDocument,
  documentName,
  activeLoan,
  pendingCompressedUploadBytes,
  onStatusChange,
  onOpenAttachment,
  onAssembleAttachment,
  onBuildUploadBytes,
  onClose,
}) => {
  const [tab, setTab] = useState<"browse" | "save" | "settings">(initialTab);
  const [configured, setConfigured] = useState(false);

  // Credentials form
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [instanceId, setInstanceId] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [credSaving, setCredSaving] = useState(false);
  const [credMessage, setCredMessage] = useState<{ ok: boolean; text: string } | null>(null);

  // Pipeline & eFolder browser
  const [folders, setFolders] = useState<string[]>([]);
  const [selectedFolder, setSelectedFolder] = useState<string>("ALL");
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [loans, setLoans] = useState<EncompassLoanSummary[]>([]);
  const [selectedLoan, setSelectedLoan] = useState<EncompassLoanSummary | null>(
    activeLoan
      ? {
          loanGuid: activeLoan.loanGuid,
          loanNumber: activeLoan.loanNumber,
          borrowerName: activeLoan.borrowerName,
          loanFolder: "",
        }
      : null
  );
  const [loadingEfolder, setLoadingEfolder] = useState(false);
  const [documents, setDocuments] = useState<EncompassDocument[]>([]);
  const [attachments, setAttachments] = useState<EncompassAttachment[]>([]);
  const [browseError, setBrowseError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  // Save to Encompass form
  const [destMode, setDestMode] = useState<"existing" | "new" | "unassigned">(
    activeLoan?.documentId ? "existing" : "unassigned"
  );
  const [targetDocId, setTargetDocId] = useState(activeLoan?.documentId ?? "");
  const [newDocName, setNewDocName] = useState("Closing Package");
  const [uploadTitle, setUploadTitle] = useState(
    documentName.replace(/\.pdf$/i, "") || "Updated PDF"
  );
  const [uploadFilename, setUploadFilename] = useState(
    documentName.endsWith(".pdf") ? documentName : `${documentName || "document"}.pdf`
  );
  const [compressBeforeUpload, setCompressBeforeUpload] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadResult, setUploadResult] = useState<{
    ok: boolean;
    locked?: boolean;
    text: string;
  } | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (activeLoan) {
      setSelectedLoan((prev) =>
        prev?.loanGuid === activeLoan.loanGuid
          ? prev
          : {
              loanGuid: activeLoan.loanGuid,
              loanNumber: activeLoan.loanNumber,
              borrowerName: activeLoan.borrowerName,
              loanFolder: "",
            }
      );
      if (activeLoan.documentId) {
        setTargetDocId(activeLoan.documentId);
        setDestMode("existing");
      }
    }
  }, [activeLoan]);

  useEffect(() => {
    const cleanName = documentName.replace(/\.pdf$/i, "") || "Updated PDF";
    setUploadTitle(cleanName);
    setUploadFilename(documentName.endsWith(".pdf") ? documentName : `${cleanName}.pdf`);
  }, [documentName]);

  useEffect(() => {
    (async () => {
      if (!window.clearPdf) return;
      const status = await window.clearPdf.encompass.getStatus();
      setConfigured(status.configured);
      onStatusChange(status.configured);
      if (status.instanceId) setInstanceId(status.instanceId);
      if (status.username) setUsername(status.username);
      if (status.configured) {
        const fRes = await window.clearPdf.encompass.listFolders();
        if (fRes.ok) setFolders(fRes.folders);
      } else if (initialTab === "browse") {
        setTab("settings");
      }
    })();
  }, []);

  useEffect(() => {
    if (selectedLoan && configured) {
      loadLoanEfolder(selectedLoan.loanGuid);
    }
  }, [selectedLoan?.loanGuid, configured]);

  const loadLoanEfolder = async (loanGuid: string) => {
    if (!window.clearPdf) return;
    setLoadingEfolder(true);
    setBrowseError(null);
    try {
      const res = await window.clearPdf.encompass.listEfolder(loanGuid);
      if (!res.ok) {
        setBrowseError(res.error || "Could not load eFolder.");
      } else {
        setDocuments(res.documents);
        setAttachments(res.attachments);
        if (res.documents.length > 0 && !targetDocId) {
          setTargetDocId(res.documents[0].id);
        }
      }
    } finally {
      setLoadingEfolder(false);
    }
  };

  const handleSearchPipeline = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!window.clearPdf) return;
    setSearching(true);
    setBrowseError(null);
    try {
      const res = await window.clearPdf.encompass.searchPipeline({
        folder: selectedFolder,
        query,
        limit: 30,
      });
      if (!res.ok) {
        setBrowseError(res.error || "Pipeline search failed.");
      } else {
        setLoans(res.loans);
      }
    } finally {
      setSearching(false);
    }
  };

  const handleSaveAndTestCreds = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!window.clearPdf) return;
    setCredSaving(true);
    setCredMessage(null);
    try {
      const saved = await window.clearPdf.encompass.saveCredentials({
        clientId: clientId.trim(),
        clientSecret: clientSecret.trim(),
        instanceId: instanceId.trim(),
        username: username.trim() || undefined,
        password: password || undefined,
      });
      if (!saved.ok) {
        setCredMessage({ ok: false, text: saved.error || "Could not save credentials." });
        return;
      }
      const tested = await window.clearPdf.encompass.testConnection();
      if (tested.ok) {
        setConfigured(true);
        onStatusChange(true);
        if (tested.folders) setFolders(tested.folders);
        setCredMessage({
          ok: true,
          text: `Connected! Found ${tested.folders?.length ?? 0} Encompass loan folders.`,
        });
      } else {
        setConfigured(false);
        onStatusChange(false);
        setCredMessage({ ok: false, text: tested.error || "Connection test failed." });
      }
    } finally {
      setCredSaving(false);
    }
  };

  const handleDownloadAndUse = async (
    att: EncompassAttachment,
    mode: "open" | "assemble"
  ) => {
    if (!window.clearPdf || !selectedLoan) return;
    setDownloadingId(att.id);
    setBrowseError(null);
    try {
      const res = await window.clearPdf.encompass.downloadAttachment(selectedLoan.loanGuid, att.id);
      if (!res.ok || !res.bytes) {
        setBrowseError(res.error || "Failed to download attachment.");
        return;
      }
      const fname = att.fileName || `${att.title || "eFolder-doc"}.pdf`;
      if (mode === "open") {
        await onOpenAttachment(res.bytes, fname, {
          loanGuid: selectedLoan.loanGuid,
          loanNumber: selectedLoan.loanNumber,
          borrowerName: selectedLoan.borrowerName,
          attachmentId: att.id,
          attachmentTitle: att.title,
          documentId: att.documentId,
          documentTitle: att.documentTitle,
        });
      } else {
        onAssembleAttachment(res.bytes, fname);
      }
    } finally {
      setDownloadingId(null);
    }
  };

  const executeUpload = async (forceUnassigned = false) => {
    if (!window.clearPdf || !selectedLoan) return;
    setUploading(true);
    setUploadResult(null);
    try {
      const bytes = pendingCompressedUploadBytes ?? (await onBuildUploadBytes(compressBeforeUpload));
      const effectiveMode = forceUnassigned ? "unassigned" : destMode;
      const res = await window.clearPdf.encompass.uploadAttachment({
        loanGuid: selectedLoan.loanGuid,
        title: uploadTitle.trim() || uploadFilename,
        filename: uploadFilename.trim().endsWith(".pdf")
          ? uploadFilename.trim()
          : `${uploadFilename.trim() || "document"}.pdf`,
        bytes,
        documentId: effectiveMode === "existing" ? targetDocId || undefined : undefined,
        documentName: effectiveMode === "new" ? newDocName.trim() || "Document" : undefined,
      });

      if (res.ok) {
        setUploadResult({
          ok: true,
          text:
            effectiveMode === "unassigned"
              ? "Saved to Unassigned Files in Encompass eFolder (original attachments preserved)."
              : "Saved as a new attachment in Encompass eFolder (original attachments preserved).",
        });
        await loadLoanEfolder(selectedLoan.loanGuid);
      } else {
        setUploadResult({
          ok: false,
          locked: res.locked,
          text: res.error || "Upload failed.",
        });
      }
    } catch (err) {
      setUploadResult({
        ok: false,
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setUploading(false);
    }
  };

  return (
    <aside className="w-96 shrink-0 bg-slate-900 border-l border-slate-800 flex flex-col h-full select-none">
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Building2 className="w-4 h-4 text-sky-400" />
          <span className="text-sm font-semibold text-slate-100">Encompass eFolder</span>
        </div>
        <button
          onClick={onClose}
          className="p-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-200 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Tabs */}
      <div className="px-3 pt-2 flex gap-1 border-b border-slate-800">
        {[
          { id: "browse", label: "Browse Files" },
          { id: "save", label: "Save to eFolder", disabled: !hasOpenDocument },
          { id: "settings", label: "API Keys" },
        ].map((t) => (
          <button
            key={t.id}
            disabled={t.disabled}
            onClick={() => setTab(t.id as typeof tab)}
            className={`px-3 py-2 text-xs font-medium border-b-2 transition cursor-pointer disabled:opacity-35 disabled:pointer-events-none ${
              tab === t.id
                ? "border-sky-500 text-sky-400"
                : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {tab === "browse" && (
          <div className="space-y-4">
            {!configured ? (
              <div className="p-4 rounded-xl bg-slate-800/70 border border-slate-700 text-center space-y-2.5">
                <KeyRound className="w-6 h-6 text-sky-400 mx-auto" />
                <p className="text-xs text-slate-300">
                  Connect your Encompass API credentials to browse and save eFolder PDFs directly.
                </p>
                <button
                  onClick={() => setTab("settings")}
                  className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium cursor-pointer"
                >
                  Enter API Keys
                </button>
              </div>
            ) : selectedLoan ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800">
                  <button
                    onClick={() => setSelectedLoan(null)}
                    className="flex items-center gap-1 text-xs text-sky-400 hover:underline cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>All Loans</span>
                  </button>
                  <div className="text-right min-w-0">
                    <div className="text-xs font-semibold text-slate-100 truncate">
                      {selectedLoan.borrowerName}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Loan #{selectedLoan.loanNumber || selectedLoan.loanGuid.slice(0, 8)}
                    </div>
                  </div>
                </div>

                {browseError && (
                  <div className="p-2.5 rounded-lg bg-rose-500/15 border border-rose-500/40 text-xs text-rose-300">
                    {browseError}
                  </div>
                )}

                {loadingEfolder ? (
                  <div className="py-10 text-center text-xs text-slate-400 space-y-2">
                    <Loader2 className="w-5 h-5 animate-spin text-sky-400 mx-auto" />
                    <p>Loading eFolder documents…</p>
                  </div>
                ) : attachments.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-400">
                    No attachments found in this loan&apos;s eFolder.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {attachments.map((att) => (
                      <div
                        key={att.id}
                        className="p-2.5 rounded-xl bg-slate-800/60 border border-slate-700/80 space-y-2"
                      >
                        <div className="flex items-start gap-2">
                          <FileText className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-medium text-slate-100 truncate" title={att.title}>
                              {att.title}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate">
                              {att.documentTitle ? `${att.documentTitle} · ` : "Unassigned · "}
                              {formatSize(att.fileSize)}
                            </div>
                          </div>
                        </div>
                        <div className="flex gap-1.5">
                          <button
                            onClick={() => handleDownloadAndUse(att, "open")}
                            disabled={downloadingId === att.id}
                            className="flex-1 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer"
                          >
                            {downloadingId === att.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <FolderOpen className="w-3 h-3" />
                            )}
                            <span>Open</span>
                          </button>
                          {hasOpenDocument && (
                            <button
                              onClick={() => handleDownloadAndUse(att, "assemble")}
                              disabled={downloadingId === att.id}
                              className="py-1.5 px-2.5 rounded-lg bg-slate-700 hover:bg-slate-600 disabled:opacity-50 text-slate-200 text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                              title="Pull pages from this file into your current PDF"
                            >
                              <Layers className="w-3 h-3" />
                              <span>+ Assemble</span>
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <form onSubmit={handleSearchPipeline} className="space-y-2">
                  <select
                    value={selectedFolder}
                    onChange={(e) => setSelectedFolder(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs text-slate-100"
                  >
                    <option value="ALL">All Folders</option>
                    {folders.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Borrower last name or loan #…"
                      className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                    />
                    <button
                      type="submit"
                      disabled={searching}
                      className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium flex items-center gap-1 cursor-pointer"
                    >
                      {searching ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Search className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </form>

                {browseError && (
                  <div className="p-2.5 rounded-lg bg-rose-500/15 border border-rose-500/40 text-xs text-rose-300">
                    {browseError}
                  </div>
                )}

                <div className="space-y-1.5">
                  {loans.map((loan) => (
                    <button
                      key={loan.loanGuid}
                      onClick={() => setSelectedLoan(loan)}
                      className="w-full text-left p-2.5 rounded-xl bg-slate-800/60 hover:bg-slate-800 border border-slate-700/80 hover:border-sky-500/50 transition cursor-pointer"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-100">
                          {loan.borrowerName}
                        </span>
                        <span className="text-[11px] text-sky-400">#{loan.loanNumber}</span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        {loan.loanFolder}
                        {loan.milestone ? ` · ${loan.milestone}` : ""}
                      </div>
                    </button>
                  ))}
                  {loans.length === 0 && !searching && (
                    <p className="text-xs text-slate-500 text-center py-6">
                      Search by borrower last name, loan number, or folder to browse eFolder files.
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {tab === "save" && (
          <div className="space-y-4">
            {!configured ? (
              <div className="p-4 rounded-xl bg-slate-800/70 border border-slate-700 text-center space-y-2">
                <p className="text-xs text-slate-300">Configure Encompass API keys first.</p>
                <button
                  onClick={() => setTab("settings")}
                  className="px-3 py-1.5 rounded-lg bg-sky-600 text-white text-xs cursor-pointer"
                >
                  Open API Keys
                </button>
              </div>
            ) : !selectedLoan ? (
              <div className="p-4 rounded-xl bg-slate-800/70 border border-slate-700 text-center space-y-2">
                <p className="text-xs text-slate-300">
                  Pick a loan in &ldquo;Browse Files&rdquo; first so we know which eFolder to save into.
                </p>
                <button
                  onClick={() => setTab("browse")}
                  className="px-3 py-1.5 rounded-lg bg-sky-600 text-white text-xs cursor-pointer"
                >
                  Select a Loan
                </button>
              </div>
            ) : (
              <>
                <div className="p-3 rounded-xl bg-slate-800/70 border border-slate-700">
                  <div className="text-[11px] text-slate-400">Target Loan</div>
                  <div className="text-xs font-semibold text-slate-100">
                    {selectedLoan.borrowerName} (#{selectedLoan.loanNumber})
                  </div>
                </div>

                {pendingCompressedUploadBytes && (
                  <div className="p-2.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-xs text-emerald-300">
                    Uploading your newly compressed PDF ({formatSize(pendingCompressedUploadBytes.byteLength)}).
                  </div>
                )}

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Attachment Title</label>
                  <input
                    type="text"
                    value={uploadTitle}
                    onChange={(e) => setUploadTitle(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Filename</label>
                  <input
                    type="text"
                    value={uploadFilename}
                    onChange={(e) => setUploadFilename(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs text-slate-100"
                  />
                </div>

                <div className="space-y-2">
                  <span className="block text-[11px] text-slate-400">eFolder Destination</span>
                  <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                    <input
                      type="radio"
                      checked={destMode === "existing"}
                      onChange={() => setDestMode("existing")}
                    />
                    <span>Attach to Existing Document</span>
                  </label>
                  {destMode === "existing" && (
                    <select
                      value={targetDocId}
                      onChange={(e) => setTargetDocId(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs text-slate-100"
                    >
                      {documents.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.title}
                        </option>
                      ))}
                    </select>
                  )}

                  <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                    <input
                      type="radio"
                      checked={destMode === "new"}
                      onChange={() => setDestMode("new")}
                    />
                    <span>Create New Document Bucket</span>
                  </label>
                  {destMode === "new" && (
                    <input
                      type="text"
                      value={newDocName}
                      onChange={(e) => setNewDocName(e.target.value)}
                      placeholder="e.g. Closing Package"
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs text-slate-100"
                    />
                  )}

                  <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                    <input
                      type="radio"
                      checked={destMode === "unassigned"}
                      onChange={() => setDestMode("unassigned")}
                    />
                    <span>Unassigned Files</span>
                  </label>
                </div>

                {!pendingCompressedUploadBytes && (
                  <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={compressBeforeUpload}
                      onChange={(e) => setCompressBeforeUpload(e.target.checked)}
                    />
                    <span>Auto-compress under 10 MB before uploading</span>
                  </label>
                )}

                <p className="text-[11px] text-slate-400">
                  Non-destructive: adds a new attachment so your original audit trail stays untouched.
                </p>

                {uploadResult && (
                  <div
                    className={`p-3 rounded-xl border text-xs space-y-2 ${
                      uploadResult.ok
                        ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                        : "bg-rose-500/15 border-rose-500/40 text-rose-300"
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      {uploadResult.ok ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      )}
                      <span>{uploadResult.text}</span>
                    </div>
                    {uploadResult.locked && (
                      <button
                        onClick={() => executeUpload(true)}
                        className="w-full py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-medium cursor-pointer"
                      >
                        Loan Locked — Save to Unassigned Files Instead
                      </button>
                    )}
                  </div>
                )}

                <button
                  onClick={() => executeUpload(false)}
                  disabled={uploading}
                  className="w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {uploading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Upload className="w-4 h-4" />
                  )}
                  <span>{uploading ? "Uploading to Encompass…" : "Upload to Encompass eFolder"}</span>
                </button>
              </>
            )}
          </div>
        )}

        {tab === "settings" && (
          <form onSubmit={handleSaveAndTestCreds} className="space-y-3">
            <p className="text-xs text-slate-400">
              Credentials are encrypted locally using {navigator.platform.includes("Mac") ? "macOS Keychain" : "Windows DPAPI"} and never sent anywhere except Encompass.
            </p>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Instance ID</label>
              <input
                type="text"
                required
                value={instanceId}
                onChange={(e) => setInstanceId(e.target.value)}
                placeholder="BE11223344"
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">API Client ID</label>
              <input
                type="text"
                required
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">API Client Secret</label>
              <input
                type="password"
                required
                value={clientSecret}
                onChange={(e) => setClientSecret(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs text-slate-100"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Username (optional)</label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Password (optional)</label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs text-slate-100"
                />
              </div>
            </div>

            {credMessage && (
              <div
                className={`p-2.5 rounded-lg border text-xs ${
                  credMessage.ok
                    ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                    : "bg-rose-500/15 border-rose-500/40 text-rose-300"
                }`}
              >
                {credMessage.text}
              </div>
            )}

            <div className="flex gap-2 pt-1">
              <button
                type="submit"
                disabled={credSaving}
                className="flex-1 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
              >
                {credSaving ? "Testing…" : "Save & Test Connection"}
              </button>
              {configured && (
                <button
                  type="button"
                  onClick={async () => {
                    await window.clearPdf?.encompass.clearCredentials();
                    setConfigured(false);
                    onStatusChange(false);
                    setCredMessage({ ok: true, text: "Saved credentials cleared." });
                  }}
                  className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-rose-600/30 text-slate-300 hover:text-rose-300 text-xs cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
          </form>
        )}
      </div>
    </aside>
  );
};
