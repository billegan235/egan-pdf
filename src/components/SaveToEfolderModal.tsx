import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Loader2,
  Search,
  Upload,
  X,
} from "lucide-react";
import type { EncompassDocument, EncompassLoanSummary } from "../../electron/types";
import type { ActiveLoanContext } from "../types/pdf";
import { activeLoanToSummary } from "../lib/efolderHelpers";
import {
  EfolderDestinationPicker,
  type EfolderDestMode,
} from "./EfolderDestinationPicker";

interface SaveToEfolderModalProps {
  documentName: string;
  activeLoan: ActiveLoanContext | null;
  lastSelectedLoan: EncompassLoanSummary | null;
  pendingCompressedUploadBytes?: Uint8Array | null;
  onBuildUploadBytes: (compressUnder10Mb: boolean) => Promise<Uint8Array>;
  onSelectLoanHistory: (loan: EncompassLoanSummary) => void;
  onStatusChange: (connected: boolean) => void;
  onOpenSettings: () => void;
  onUploadSuccess?: (loan: EncompassLoanSummary, destinationLabel: string) => void;
  onClose: () => void;
}

function formatSize(bytes?: number): string {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const SaveToEfolderModal: React.FC<SaveToEfolderModalProps> = ({
  documentName,
  activeLoan,
  lastSelectedLoan,
  pendingCompressedUploadBytes,
  onBuildUploadBytes,
  onSelectLoanHistory,
  onStatusChange,
  onOpenSettings,
  onUploadSuccess,
  onClose,
}) => {
  const initialLoan = activeLoanToSummary(activeLoan) ?? lastSelectedLoan;
  const [checkingStatus, setCheckingStatus] = useState(true);
  const [configured, setConfigured] = useState(false);

  // Loan search state
  const [folders, setFolders] = useState<string[]>([]);
  const [selectedFolder, setSelectedFolder] = useState<string>("ALL");
  const [query, setQuery] = useState("");
  const [searchingLoans, setSearchingLoans] = useState(false);
  const [loans, setLoans] = useState<EncompassLoanSummary[]>([]);
  const [loanSearchError, setLoanSearchError] = useState<string | null>(null);
  const [selectedLoan, setSelectedLoan] = useState<EncompassLoanSummary | null>(initialLoan);
  const [pickingLoan, setPickingLoan] = useState<boolean>(!initialLoan);

  // Document placeholders state
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [docsError, setDocsError] = useState<string | null>(null);
  const [documents, setDocuments] = useState<EncompassDocument[]>([]);

  // Destination & file metadata
  const [destMode, setDestMode] = useState<EfolderDestMode>(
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

  const selectedDoc = useMemo(
    () => documents.find((d) => d.id === targetDocId) ?? null,
    [documents, targetDocId]
  );

  const runPipelineSearch = async (folderOverride?: string, queryOverride?: string) => {
    if (!window.clearPdf) return;
    setSearchingLoans(true);
    setLoanSearchError(null);
    try {
      const res = await window.clearPdf.encompass.searchPipeline({
        folder: folderOverride ?? selectedFolder,
        query: queryOverride ?? query,
        limit: 30,
      });
      if (!res.ok) {
        setLoanSearchError(res.error || "Could not search Encompass loan files.");
      } else {
        setLoans(res.loans);
      }
    } finally {
      setSearchingLoans(false);
    }
  };

  const loadLoanEfolder = async (loanGuid: string) => {
    if (!window.clearPdf) return;
    setLoadingDocs(true);
    setDocsError(null);
    try {
      const res = await window.clearPdf.encompass.listEfolder(loanGuid);
      if (!res.ok) {
        setDocsError(res.error || "Could not load eFolder documents for this loan.");
        setDocuments([]);
      } else {
        setDocuments(res.documents);
        if (
          res.documents.length > 0 &&
          (!targetDocId || !res.documents.some((d) => d.id === targetDocId))
        ) {
          setTargetDocId(res.documents[0].id);
        }
      }
    } finally {
      setLoadingDocs(false);
    }
  };

  useEffect(() => {
    (async () => {
      if (!window.clearPdf) {
        setCheckingStatus(false);
        return;
      }
      try {
        const status = await window.clearPdf.encompass.getStatus();
        setConfigured(status.configured);
        onStatusChange(status.configured);
        if (status.configured) {
          const fRes = await window.clearPdf.encompass.listFolders();
          if (fRes.ok) setFolders(fRes.folders);
          if (!initialLoan) {
            await runPipelineSearch("ALL", "");
          }
        }
      } finally {
        setCheckingStatus(false);
      }
    })();
  }, []);

  useEffect(() => {
    if (configured && selectedLoan && !pickingLoan) {
      loadLoanEfolder(selectedLoan.loanGuid);
    }
  }, [configured, selectedLoan?.loanGuid, pickingLoan]);

  const handleOpenLoanPicker = () => {
    setPickingLoan(true);
    setUploadResult(null);
    if (loans.length === 0 && configured) {
      void runPipelineSearch();
    }
  };

  const handlePickLoan = (loan: EncompassLoanSummary) => {
    setSelectedLoan(loan);
    onSelectLoanHistory(loan);
    setPickingLoan(false);
    setUploadResult(null);
    setTargetDocId("");
    if (activeLoan?.loanGuid === loan.loanGuid && activeLoan.documentId) {
      setTargetDocId(activeLoan.documentId);
      setDestMode("existing");
    } else {
      setDestMode("unassigned");
    }
  };

  const handleDestModeChange = (mode: EfolderDestMode) => {
    setDestMode(mode);
    if (mode === "existing" && !targetDocId && documents.length > 0) {
      setTargetDocId(documents[0].id);
    }
  };

  const executeUpload = async (forceUnassigned = false) => {
    if (!window.clearPdf || !selectedLoan) return;
    setUploading(true);
    setUploadResult(null);
    try {
      const bytes =
        pendingCompressedUploadBytes ?? (await onBuildUploadBytes(compressBeforeUpload));
      const effectiveMode: EfolderDestMode = forceUnassigned ? "unassigned" : destMode;
      const cleanFilename = uploadFilename.trim().toLowerCase().endsWith(".pdf")
        ? uploadFilename.trim()
        : `${uploadFilename.trim() || "document"}.pdf`;

      const res = await window.clearPdf.encompass.uploadAttachment({
        loanGuid: selectedLoan.loanGuid,
        title: uploadTitle.trim() || cleanFilename,
        filename: cleanFilename,
        bytes,
        documentId: effectiveMode === "existing" ? targetDocId || undefined : undefined,
        documentName:
          effectiveMode === "new" ? newDocName.trim() || "Document" : undefined,
      });

      if (res.ok) {
        const destLabel =
          effectiveMode === "unassigned"
            ? "Unassigned Files"
            : effectiveMode === "new"
              ? newDocName.trim() || "New Document"
              : selectedDoc?.title || "Document Placeholder";
        setUploadResult({
          ok: true,
          text: `Saved to "${destLabel}" on ${selectedLoan.borrowerName} (#${selectedLoan.loanNumber}).`,
        });
        onUploadSuccess?.(selectedLoan, destLabel);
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

  const uploadDisabled =
    uploading ||
    !selectedLoan ||
    pickingLoan ||
    (destMode === "existing" && !targetDocId) ||
    (destMode === "new" && !newDocName.trim());

  const uploadButtonLabel = uploading
    ? "Uploading to Encompass…"
    : destMode === "unassigned"
      ? "Save to Unassigned Files"
      : destMode === "new"
        ? "Create Placeholder & Save"
        : selectedDoc
          ? `Save to "${selectedDoc.title}"`
          : "Save to eFolder";

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Building2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <h2 className="text-sm font-semibold text-slate-100">Save to Encompass eFolder</h2>
            <span className="text-xs text-slate-400 truncate max-w-60">— {documentName}</span>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {checkingStatus ? (
            <div className="py-12 text-center space-y-2 text-xs text-slate-400">
              <Loader2 className="w-6 h-6 animate-spin text-sky-400 mx-auto" />
              <p>Checking Encompass connection…</p>
            </div>
          ) : !configured ? (
            <div className="p-6 rounded-2xl bg-slate-800/60 border border-slate-700 text-center space-y-3">
              <p className="text-sm font-medium text-slate-100">
                Encompass API credentials are not configured yet
              </p>
              <p className="text-xs text-slate-400">
                Connect your Encompass instance once to browse loans and save PDFs directly to eFolder.
              </p>
              <button
                onClick={onOpenSettings}
                className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium cursor-pointer"
              >
                Open API Keys Settings
              </button>
            </div>
          ) : (
            <>
              {/* Step 1: Loan File Selector */}
              {selectedLoan && !pickingLoan ? (
                <div className="p-3 rounded-xl bg-slate-800/70 border border-slate-700 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[11px] text-slate-400">Destination Loan File</div>
                    <div className="text-sm font-semibold text-slate-100 truncate">
                      {selectedLoan.borrowerName}{" "}
                      <span className="text-sky-400 font-medium">
                        (#{selectedLoan.loanNumber || selectedLoan.loanGuid.slice(0, 8)})
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleOpenLoanPicker}
                    className="shrink-0 px-3 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-100 text-xs font-medium cursor-pointer"
                  >
                    Change Loan File…
                  </button>
                </div>
              ) : (
                <div className="p-4 rounded-2xl bg-slate-800/50 border border-slate-700 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-100">
                      Choose Encompass Loan File
                    </span>
                    {selectedLoan && (
                      <button
                        type="button"
                        onClick={() => setPickingLoan(false)}
                        className="text-xs text-sky-400 hover:underline cursor-pointer"
                      >
                        Cancel
                      </button>
                    )}
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void runPipelineSearch();
                    }}
                    className="flex flex-wrap gap-2"
                  >
                    <select
                      value={selectedFolder}
                      onChange={(e) => setSelectedFolder(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100"
                    >
                      <option value="ALL">All Folders</option>
                      {folders.map((f) => (
                        <option key={f} value={f}>
                          {f}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Borrower last name or loan #…"
                      className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                    />
                    <button
                      type="submit"
                      disabled={searchingLoans}
                      className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                    >
                      {searchingLoans ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Search className="w-3.5 h-3.5" />
                      )}
                      <span>Search</span>
                    </button>
                  </form>

                  {loanSearchError && (
                    <div className="p-2.5 rounded-lg bg-rose-500/15 border border-rose-500/40 text-xs text-rose-300">
                      {loanSearchError}
                    </div>
                  )}

                  {searchingLoans ? (
                    <div className="py-6 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
                      <span>Searching loan pipeline…</span>
                    </div>
                  ) : (
                    <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
                      {loans.map((loan) => (
                        <button
                          key={loan.loanGuid}
                          type="button"
                          onClick={() => handlePickLoan(loan)}
                          className={`w-full text-left p-2.5 rounded-xl border transition cursor-pointer ${
                            selectedLoan?.loanGuid === loan.loanGuid
                              ? "bg-sky-600/20 border-sky-500"
                              : "bg-slate-900/70 hover:bg-slate-800 border-slate-700/80 hover:border-sky-500/50"
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-slate-100">
                              {loan.borrowerName}
                            </span>
                            <span className="text-[11px] text-sky-400">#{loan.loanNumber}</span>
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {loan.loanFolder}
                            {loan.milestone ? ` · ${loan.milestone}` : ""}
                          </div>
                        </button>
                      ))}
                      {loans.length === 0 && !loanSearchError && (
                        <p className="text-xs text-slate-400 text-center py-5">
                          No matching loans found. Search by borrower last name, loan number, or choose a folder above.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Step 2: File Info + Unassigned / Document Placeholders */}
              {selectedLoan && !pickingLoan && (
                <>
                  {pendingCompressedUploadBytes && (
                    <div className="p-2.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-xs text-emerald-300">
                      Uploading your newly compressed PDF ({formatSize(pendingCompressedUploadBytes.byteLength)}).
                    </div>
                  )}

                  {docsError && (
                    <div className="p-2.5 rounded-lg bg-rose-500/15 border border-rose-500/40 text-xs text-rose-300">
                      {docsError}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">
                        Attachment Title
                      </label>
                      <input
                        type="text"
                        value={uploadTitle}
                        onChange={(e) => setUploadTitle(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">
                        PDF Filename
                      </label>
                      <input
                        type="text"
                        value={uploadFilename}
                        onChange={(e) => setUploadFilename(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                      />
                    </div>
                  </div>

                  <EfolderDestinationPicker
                    documents={documents}
                    loadingDocuments={loadingDocs}
                    destMode={destMode}
                    targetDocId={targetDocId}
                    newDocName={newDocName}
                    onChangeDestMode={handleDestModeChange}
                    onChangeTargetDocId={setTargetDocId}
                    onChangeNewDocName={setNewDocName}
                  />

                  {!pendingCompressedUploadBytes && (
                    <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={compressBeforeUpload}
                        onChange={(e) => setCompressBeforeUpload(e.target.checked)}
                        className="rounded border-slate-600 bg-slate-800 text-emerald-500"
                      />
                      <span>Auto-compress under 10 MB before uploading</span>
                    </label>
                  )}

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
                          type="button"
                          onClick={() => void executeUpload(true)}
                          className="w-full py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-medium cursor-pointer"
                        >
                          Loan Locked — Save to Unassigned Files Instead
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        {!checkingStatus && configured && (
          <div className="px-5 py-3.5 border-t border-slate-800 flex items-center justify-between gap-3 shrink-0 bg-slate-900/95">
            <span className="text-[11px] text-slate-400">
              Non-destructive: adds a new attachment so original files stay untouched.
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium cursor-pointer"
              >
                {uploadResult?.ok ? "Done" : "Cancel"}
              </button>
              {selectedLoan && !pickingLoan && (
                <button
                  type="button"
                  onClick={() => void executeUpload(false)}
                  disabled={uploadDisabled}
                  className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  {uploading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  <span className="max-w-56 truncate">{uploadButtonLabel}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
