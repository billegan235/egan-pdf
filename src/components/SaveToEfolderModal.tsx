import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Loader2,
  Search,
  Sparkles,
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
  onBuildClassificationInput?: () => Promise<{ textPreview: string; pdfBytes?: Uint8Array }>;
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
  onBuildClassificationInput,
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
  const [classifying, setClassifying] = useState(false);
  const [autoMatch, setAutoMatch] = useState<{
    documentId: string;
    documentTitle: string;
    confidence: number;
  } | null>(null);
  const [autoHint, setAutoHint] = useState<string | null>(null);
  const userTouchedDestRef = useRef(false);
  const classifySeqRef = useRef(0);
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

  const runAutoClassify = async (
    docs: EncompassDocument[],
    loanGuid: string,
    force = false
  ) => {
    if (!window.clearPdf?.ai?.classifyEfolder || docs.length === 0) return;
    if (!force && activeLoan?.loanGuid === loanGuid && activeLoan.documentId) return;
    if (!force && userTouchedDestRef.current) return;

    const seq = ++classifySeqRef.current;
    setClassifying(true);
    setAutoHint(null);
    if (force) setAutoMatch(null);
    try {
      const input: { textPreview: string; pdfBytes?: Uint8Array } = onBuildClassificationInput
        ? await onBuildClassificationInput().catch(() => ({ textPreview: "" }))
        : { textPreview: "" };
      const res = await window.clearPdf.ai.classifyEfolder({
        documentName,
        textPreview: input.textPreview,
        pdfBytes: input.pdfBytes,
        documents: docs,
      });
      if (classifySeqRef.current !== seq) return;
      if (res.ok && res.matched && res.documentId) {
        if (force || !userTouchedDestRef.current) {
          setDestMode("existing");
          setTargetDocId(res.documentId);
          setAutoMatch({
            documentId: res.documentId,
            documentTitle: res.documentTitle || "Document Placeholder",
            confidence: res.confidence || 0,
          });
        }
      } else if (force) {
        setAutoHint("No high-confidence placeholder match — pick a bucket manually.");
      }
    } catch {
      // Fail open silently
    } finally {
      if (classifySeqRef.current === seq) {
        setClassifying(false);
      }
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
        void runAutoClassify(res.documents, loanGuid, false);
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
    classifySeqRef.current += 1;
    userTouchedDestRef.current = false;
    setAutoMatch(null);
    setAutoHint(null);
    setClassifying(false);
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
    userTouchedDestRef.current = true;
    setDestMode(mode);
    if (mode === "existing" && !targetDocId && documents.length > 0) {
      setTargetDocId(documents[0].id);
    }
  };

  const handleManualTargetDocChange = (id: string) => {
    userTouchedDestRef.current = true;
    setTargetDocId(id);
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
    <div className="fixed inset-0 z-50 bg-[#0c1f33]/65 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-[#fffaf3] border-2 border-[#c4a265] shadow-2xl overflow-hidden text-[#1c1915]">
        {/* Header */}
        <div className="px-5 py-3.5 bg-[#0c1f33] border-b border-[#c4a265]/40 flex items-center justify-between shrink-0 text-[#fffaf3]">
          <div className="flex items-center gap-2 min-w-0">
            <Building2 className="w-4 h-4 text-[#c4a265] shrink-0" />
            <h2 className="font-egan-display text-sm font-semibold">Save to Encompass eFolder</h2>
            <span className="text-xs text-[#cfc4b3] truncate max-w-60">&mdash; {documentName}</span>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 hover:bg-[#16304a] text-[#cfc4b3] hover:text-[#fffaf3] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {checkingStatus ? (
            <div className="py-12 text-center space-y-2 text-xs text-[#6b6459]">
              <Loader2 className="w-6 h-6 animate-spin text-[#a67c3d] mx-auto" />
              <p>Checking Encompass connection…</p>
            </div>
          ) : !configured ? (
            <div className="p-6 bg-[#f6f1e8] border border-[#cfc4b3] text-center space-y-3">
              <p className="font-egan-display text-sm font-semibold text-[#0c1f33]">
                Encompass API credentials are not configured yet
              </p>
              <p className="text-xs text-[#6b6459]">
                Connect your Encompass instance once to browse loans and save PDFs directly to eFolder.
              </p>
              <button
                onClick={onOpenSettings}
                className="px-4 py-2 bg-[#0c1f33] hover:bg-[#16304a] text-[#fffaf3] text-xs font-medium cursor-pointer"
              >
                Open API Keys Settings
              </button>
            </div>
          ) : (
            <>
              {/* Step 1: Loan File Selector */}
              {selectedLoan && !pickingLoan ? (
                <div className="p-3 bg-[#f6f1e8] border border-[#cfc4b3] flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[11px] text-[#6b6459]">Destination Loan File</div>
                    <div className="text-sm font-semibold text-[#0c1f33] truncate">
                      {selectedLoan.borrowerName}{" "}
                      <span className="text-[#85602e] font-mono">
                        (#{selectedLoan.loanNumber || selectedLoan.loanGuid.slice(0, 8)})
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleOpenLoanPicker}
                    className="shrink-0 px-3 py-1.5 bg-[#ede6d9] hover:bg-[#dfd6c7] border border-[#cfc4b3] text-[#1c1915] text-xs font-medium cursor-pointer"
                  >
                    Change Loan File…
                  </button>
                </div>
              ) : (
                <div className="p-4 bg-[#f6f1e8] border border-[#cfc4b3] space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#0c1f33]">
                      Choose Encompass Loan File
                    </span>
                    {selectedLoan && (
                      <button
                        type="button"
                        onClick={() => setPickingLoan(false)}
                        className="text-xs font-semibold text-[#85602e] hover:underline cursor-pointer"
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
                      className="px-2.5 py-1.5 bg-[#fffaf3] border border-[#cfc4b3] text-xs text-[#1c1915]"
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
                      className="flex-1 min-w-[180px] px-2.5 py-1.5 bg-[#fffaf3] border border-[#cfc4b3] text-xs text-[#1c1915] focus:outline-none focus:border-[#0c1f33]"
                    />
                    <button
                      type="submit"
                      disabled={searchingLoans}
                      className="px-3 py-1.5 bg-[#0c1f33] hover:bg-[#16304a] disabled:opacity-50 text-[#fffaf3] text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                    >
                      {searchingLoans ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Search className="w-3.5 h-3.5 text-[#c4a265]" />
                      )}
                      <span>Search</span>
                    </button>
                  </form>

                  {loanSearchError && (
                    <div className="p-2.5 bg-[#8f3d32]/10 border border-[#8f3d32]/40 text-xs text-[#8f3d32]">
                      {loanSearchError}
                    </div>
                  )}

                  {searchingLoans ? (
                    <div className="py-6 text-center text-xs text-[#6b6459] flex items-center justify-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-[#a67c3d]" />
                      <span>Searching loan pipeline…</span>
                    </div>
                  ) : (
                    <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
                      {loans.map((loan) => (
                        <button
                          key={loan.loanGuid}
                          type="button"
                          onClick={() => handlePickLoan(loan)}
                          className={`w-full text-left p-2.5 border transition cursor-pointer ${
                            selectedLoan?.loanGuid === loan.loanGuid
                              ? "bg-[#c4a265]/20 border-[#a67c3d]"
                              : "bg-[#fffaf3] hover:bg-[#ede6d9] border-[#cfc4b3] hover:border-[#a67c3d]"
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-[#0c1f33]">
                              {loan.borrowerName}
                            </span>
                            <span className="text-[11px] font-mono text-[#85602e]">#{loan.loanNumber}</span>
                          </div>
                          <div className="text-[11px] text-[#6b6459] mt-0.5">
                            {loan.loanFolder}
                            {loan.milestone ? ` · ${loan.milestone}` : ""}
                          </div>
                        </button>
                      ))}
                      {loans.length === 0 && !loanSearchError && (
                        <p className="text-xs text-[#6b6459] text-center py-5">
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
                    <div className="p-2.5 bg-[#2f5d50]/10 border border-[#2f5d50]/35 text-xs text-[#2f5d50]">
                      Uploading your newly compressed PDF ({formatSize(pendingCompressedUploadBytes.byteLength)}).
                    </div>
                  )}

                  {docsError && (
                    <div className="p-2.5 bg-[#8f3d32]/10 border border-[#8f3d32]/40 text-xs text-[#8f3d32]">
                      {docsError}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-[#6b6459] mb-1">
                        Attachment Title
                      </label>
                      <input
                        type="text"
                        value={uploadTitle}
                        onChange={(e) => setUploadTitle(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-[#f6f1e8] border border-[#cfc4b3] text-xs text-[#1c1915] focus:outline-none focus:border-[#0c1f33]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#6b6459] mb-1">
                        PDF Filename
                      </label>
                      <input
                        type="text"
                        value={uploadFilename}
                        onChange={(e) => setUploadFilename(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-[#f6f1e8] border border-[#cfc4b3] text-xs text-[#1c1915] focus:outline-none focus:border-[#0c1f33]"
                      />
                    </div>
                  </div>

                  {(classifying || autoMatch || autoHint || documents.length > 0) && (
                    <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-[#f6f1e8] border border-[#cfc4b3] text-[11px]">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {classifying ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#a67c3d] shrink-0" />
                            <span className="text-[#6b6459] truncate">
                              Gemini Decision 2 checking eFolder placeholders…
                            </span>
                          </>
                        ) : autoMatch ? (
                          <>
                            <Sparkles className="w-3.5 h-3.5 text-[#2f5d50] shrink-0" />
                            <span className="text-[#2f5d50] font-medium truncate">
                              Auto-matched to &ldquo;{autoMatch.documentTitle}&rdquo; (
                              {Math.round(autoMatch.confidence * 100)}%)
                            </span>
                          </>
                        ) : autoHint ? (
                          <span className="text-[#6b6459] truncate">{autoHint}</span>
                        ) : (
                          <>
                            <Sparkles className="w-3.5 h-3.5 text-[#a67c3d] shrink-0" />
                            <span className="text-[#6b6459] truncate">
                              Let Gemini Decision 2 suggest the matching bucket
                            </span>
                          </>
                        )}
                      </div>
                      {documents.length > 0 && selectedLoan && (
                        <button
                          type="button"
                          disabled={classifying || loadingDocs}
                          onClick={() => void runAutoClassify(documents, selectedLoan.loanGuid, true)}
                          className="shrink-0 px-2 py-0.5 bg-[#fffaf3] hover:bg-[#ede6d9] disabled:opacity-45 border border-[#cfc4b3] text-[#0c1f33] font-medium cursor-pointer"
                        >
                          {autoMatch ? "Re-check" : "Auto-Pick Bucket"}
                        </button>
                      )}
                    </div>
                  )}

                  <EfolderDestinationPicker
                    documents={documents}
                    loadingDocuments={loadingDocs}
                    destMode={destMode}
                    targetDocId={targetDocId}
                    newDocName={newDocName}
                    onChangeDestMode={handleDestModeChange}
                    onChangeTargetDocId={handleManualTargetDocChange}
                    onChangeNewDocName={setNewDocName}
                  />

                  {!pendingCompressedUploadBytes && (
                    <label className="flex items-center gap-2 text-xs text-[#1c1915] cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={compressBeforeUpload}
                        onChange={(e) => setCompressBeforeUpload(e.target.checked)}
                        className="border-[#cfc4b3] bg-[#f6f1e8] accent-[#2f5d50]"
                      />
                      <span>Auto-compress under 10 MB before uploading</span>
                    </label>
                  )}

                  {uploadResult && (
                    <div
                      className={`p-3 border text-xs space-y-2 ${
                        uploadResult.ok
                          ? "bg-[#2f5d50]/10 border-[#2f5d50]/40 text-[#2f5d50]"
                          : "bg-[#8f3d32]/10 border-[#8f3d32]/40 text-[#8f3d32]"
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
                          className="w-full py-1.5 bg-[#a67c3d] hover:bg-[#85602e] text-[#fffaf3] text-xs font-medium cursor-pointer"
                        >
                          Loan Locked &mdash; Save to Unassigned Files Instead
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
          <div className="px-5 py-3.5 border-t border-[#cfc4b3] flex items-center justify-between gap-3 shrink-0 bg-[#ede6d9]">
            <span className="text-[11px] text-[#6b6459]">
              Non-destructive: adds a new attachment so original files stay untouched.
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 bg-[#fffaf3] hover:bg-[#f6f1e8] border border-[#cfc4b3] text-[#1c1915] text-xs font-medium cursor-pointer"
              >
                {uploadResult?.ok ? "Done" : "Cancel"}
              </button>
              {selectedLoan && !pickingLoan && (
                <button
                  type="button"
                  onClick={() => void executeUpload(false)}
                  disabled={uploadDisabled}
                  className="px-4 py-1.5 bg-[#2f5d50] hover:bg-[#244a3f] disabled:opacity-40 text-[#fffaf3] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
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
