import React from "react";
import {
  AlertTriangle,
  Eye,
  FileWarning,
  Link2,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  X,
} from "lucide-react";
import type { PdfSecurityReport } from "../lib/pdfSecurityScanner";
import {
  extractEmailDomain,
  type PdfSafetySettings,
  type TrustedSenderMatch,
} from "../lib/trustedSendersStore";

interface PdfSafetyBannerProps {
  report: PdfSecurityReport;
  settings: PdfSafetySettings;
  trustedMatch: TrustedSenderMatch;
  sessionApproved: boolean;
  dismissed: boolean;
  isDisarming: boolean;
  disarmProgress: { done: number; total: number } | null;
  onDisarm: () => void;
  onTrustSenderEmail: (email: string) => void;
  onOpenSafetyModal: () => void;
  onDismiss: () => void;
}

export const PdfSafetyBanner: React.FC<PdfSafetyBannerProps> = ({
  report,
  settings,
  trustedMatch,
  sessionApproved,
  dismissed,
  isDisarming,
  disarmProgress,
  onDisarm,
  onTrustSenderEmail,
  onOpenSafetyModal,
  onDismiss,
}) => {
  if (!settings.verificationEnabled) return null;
  if (dismissed && !(report.riskLevel === "high" && !trustedMatch.trusted && !sessionApproved)) {
    return null;
  }

  if (report.disarmed) {
    return (
      <div className="shrink-0 bg-[#ebf3ef] border-b border-[#2f5d50]/35 px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#1d3f35]">
        <div className="flex items-center gap-2 min-w-0">
          <ShieldCheck className="w-4 h-4 text-[#2f5d50] shrink-0" />
          <span>
            <strong className="font-semibold">Disarmed Safe Copy</strong> — scripts, clickable
            links, and hidden attachments were permanently stripped.
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenSafetyModal}
            className="px-2 py-0.5 bg-[#fffaf3] hover:bg-[#f6f1e8] border border-[#2f5d50]/35 text-[#1d3f35] font-medium cursor-pointer"
          >
            Report
          </button>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss safe banner"
            className="p-0.5 text-[#2f5d50] hover:text-[#1d3f35] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  if (report.riskLevel === "safe") return null;

  const senderEmail = report.provenance?.senderEmail;
  const activeTitles = report.findings
    .filter((f) => f.severity === "high" || f.severity === "caution")
    .map((f) => f.title)
    .slice(0, 3)
    .join(" · ");

  if (trustedMatch.trusted) {
    return (
      <div className="shrink-0 bg-[#f4f1e6] border-b border-[#c4a265] px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#1c1915]">
        <div className="flex items-center gap-2 min-w-0">
          <UserCheck className="w-4 h-4 text-[#2f5d50] shrink-0" />
          <span className="truncate">
            <strong className="font-semibold text-[#2f5d50]">
              Trusted sender ({trustedMatch.ruleLabel})
            </strong>{" "}
            — active PDF elements detected ({activeTitles}).
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenSafetyModal}
            className="px-2 py-0.5 bg-[#fffaf3] hover:bg-[#ede6d9] border border-[#cfc4b3] text-[#1c1915] font-medium cursor-pointer"
          >
            Inspect
          </button>
          {!report.hasInvalidHeader && (
            <button
              type="button"
              onClick={onDisarm}
              disabled={isDisarming}
              className="px-2 py-0.5 bg-[#2f5d50] hover:bg-[#244a3f] disabled:opacity-60 text-[#fffaf3] font-medium inline-flex items-center gap-1 cursor-pointer"
            >
              {isDisarming && <Loader2 className="w-3 h-3 animate-spin" />}
              <span>
                {isDisarming && disarmProgress
                  ? `Disarming ${disarmProgress.done}/${disarmProgress.total}…`
                  : "Disarm Copy"}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss trusted sender banner"
            className="p-0.5 text-[#6b6459] hover:text-[#1c1915] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  const isHigh = report.riskLevel === "high";
  const preservationNote =
    report.hasDigitalSignatures || report.hasInteractiveForms
      ? report.hasDigitalSignatures
        ? "Contains digital signature validation."
        : "Contains fillable form fields."
      : "";

  return (
    <div
      className={`shrink-0 border-b px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs ${
        isHigh
          ? "bg-[#f9ecea] border-[#8f3d32]/45 text-[#5e211a]"
          : "bg-[#fbf3e2] border-[#c4a265] text-[#5c4316]"
      }`}
    >
      <div className="flex items-center gap-2 min-w-0 flex-1">
        {isHigh ? (
          <ShieldAlert className="w-4 h-4 text-[#8f3d32] shrink-0" />
        ) : (
          <AlertTriangle className="w-4 h-4 text-[#a67c3d] shrink-0" />
        )}
        <div className="min-w-0">
          <span className="font-semibold">
            {isHigh ? "High-Risk PDF Elements Detected:" : "Caution — Active PDF Content:"}
          </span>{" "}
          <span>{activeTitles}</span>
          {preservationNote && (
            <span className="ml-1.5 text-[11px] opacity-85">({preservationNote})</span>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
        {!report.hasInvalidHeader && (
          <button
            type="button"
            onClick={onDisarm}
            disabled={isDisarming}
            className="px-2.5 py-1 bg-[#2f5d50] hover:bg-[#244a3f] disabled:opacity-60 text-[#fffaf3] font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            {isDisarming && <Loader2 className="w-3 h-3 animate-spin" />}
            <span>
              {isDisarming && disarmProgress
                ? `Disarming ${disarmProgress.done}/${disarmProgress.total}…`
                : "Disarm Safe Copy"}
            </span>
          </button>
        )}
        {senderEmail && (
          <button
            type="button"
            onClick={() => onTrustSenderEmail(senderEmail)}
            className="px-2.5 py-1 bg-[#fffaf3] hover:bg-[#f6f1e8] border border-[#cfc4b3] text-[#0c1f33] font-semibold cursor-pointer"
          >
            Trust Sender
          </button>
        )}
        <button
          type="button"
          onClick={onOpenSafetyModal}
          className="px-2.5 py-1 bg-[#fffaf3] hover:bg-[#f6f1e8] border border-[#cfc4b3] text-[#1c1915] font-medium cursor-pointer"
        >
          Inspect
        </button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss warning banner"
          className="p-1 opacity-75 hover:opacity-100 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

interface PdfQuarantineOverlayProps {
  documentName: string;
  report: PdfSecurityReport;
  isDisarming: boolean;
  disarmProgress: { done: number; total: number } | null;
  onDisarm: () => void;
  onTrustSenderEmail: (email: string) => void;
  onTrustSenderDomain: (domain: string) => void;
  onApproveOnce: () => void;
  onOpenSafetyModal: () => void;
  onCloseDocument: () => void;
}

export const PdfQuarantineOverlay: React.FC<PdfQuarantineOverlayProps> = ({
  documentName,
  report,
  isDisarming,
  disarmProgress,
  onDisarm,
  onTrustSenderEmail,
  onTrustSenderDomain,
  onApproveOnce,
  onOpenSafetyModal,
  onCloseDocument,
}) => {
  const senderEmail = report.provenance?.senderEmail;
  const senderDomain = extractEmailDomain(senderEmail);
  const suspiciousLinks = report.links.filter((l) => l.suspicious);
  const riskFindings = report.findings.filter(
    (f) => f.severity === "high" || f.severity === "caution"
  );

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-[#f6f1e8] flex items-center justify-center p-6">
      <div className="w-full max-w-xl bg-[#fffaf3] border-2 border-[#8f3d32] shadow-xl p-6 space-y-4 text-[#1c1915]">
        <div className="flex items-start justify-between gap-3 border-b border-[#d9d0c2] pb-3.5">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 bg-[#f9ecea] border border-[#8f3d32]/40 flex items-center justify-center shrink-0">
              {report.hasInvalidHeader ? (
                <FileWarning className="w-5 h-5 text-[#8f3d32]" />
              ) : (
                <ShieldAlert className="w-5 h-5 text-[#8f3d32]" />
              )}
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#8f3d32]">
                {report.hasInvalidHeader
                  ? "Blocked: Not a Valid PDF File"
                  : "High-Risk PDF Paused by Verification Mode"}
              </div>
              <h2 className="font-egan-display text-lg font-bold text-[#0c1f33] truncate mt-0.5">
                {documentName}
              </h2>
              <div className="text-xs text-[#6b6459] mt-0.5 truncate">
                Source: <span className="font-medium text-[#1c1915]">{report.provenance?.sourceLabel || "Local File"}</span>
                {senderEmail ? ` · Sender: ${senderEmail}` : " · Unknown / local sender"}
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#6b6459]">
            What Was Flagged
          </div>
          <div className="space-y-1.5">
            {riskFindings.map((f, idx) => (
              <div
                key={`${f.code}-${idx}`}
                className="p-2.5 bg-[#f6f1e8] border border-[#d9d0c2] flex items-start gap-2 text-xs"
              >
                <span
                  className={`px-1.5 py-0.5 text-[10px] font-bold uppercase shrink-0 ${
                    f.severity === "high"
                      ? "bg-[#8f3d32] text-[#fffaf3]"
                      : "bg-[#c4a265] text-[#0c1f33]"
                  }`}
                >
                  {f.severity === "high" ? "High" : "Caution"}
                </span>
                <div className="min-w-0">
                  <div className="font-semibold text-[#1c1915]">{f.title}</div>
                  <div className="text-[11px] text-[#6b6459]">{f.detail}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {suspiciousLinks.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#6b6459] flex items-center gap-1.5">
              <Link2 className="w-3.5 h-3.5 text-[#8f3d32]" />
              <span>Suspicious Embedded Links (Non-Clickable Preview)</span>
            </div>
            <div className="bg-[#f6f1e8] border border-[#d9d0c2] p-2.5 space-y-1.5 max-h-28 overflow-y-auto">
              {suspiciousLinks.map((lnk, i) => (
                <div key={`${lnk.url}-${i}`} className="text-[11px]">
                  <div className="font-mono text-[#8f3d32] break-all select-text">{lnk.url}</div>
                  {lnk.reason && <div className="text-[#6b6459]">{lnk.reason}</div>}
                </div>
              ))}
            </div>
          </div>
        )}

        {(report.hasDigitalSignatures || report.hasInteractiveForms) && !report.hasInvalidHeader && (
          <div className="p-2.5 bg-[#f4f1e6] border border-[#c4a265] text-[11px] text-[#4a3712]">
            <strong className="font-semibold">Before you Disarm:</strong>{" "}
            {report.hasDigitalSignatures
              ? "This file carries a cryptographic digital signature. Disarming makes the copy 100% inert while keeping visible signatures intact, but removes certificate verification data. "
              : ""}
            {report.hasInteractiveForms
              ? "Fillable form boxes will become flat visual pages when disarmed. "
              : ""}
            If you verified the sender personally, choose <strong>Trust Sender</strong> or{" "}
            <strong>Open Original Anyway</strong> to keep those fields intact.
          </div>
        )}

        {report.hasInvalidHeader ? (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={onCloseDocument}
              className="px-4 py-2 bg-[#8f3d32] hover:bg-[#742f26] text-[#fffaf3] text-xs font-semibold cursor-pointer"
            >
              Close Blocked File
            </button>
            <button
              type="button"
              onClick={onOpenSafetyModal}
              className="px-3 py-2 bg-[#fffaf3] hover:bg-[#ede6d9] border border-[#cfc4b3] text-[#1c1915] text-xs font-medium cursor-pointer"
            >
              Inspect Technical Details
            </button>
          </div>
        ) : (
          <div className="space-y-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onDisarm}
                disabled={isDisarming}
                className="px-4 py-2 bg-[#2f5d50] hover:bg-[#244a3f] disabled:opacity-60 text-[#fffaf3] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {isDisarming ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5 text-[#c4a265]" />
                )}
                <span>
                  {isDisarming && disarmProgress
                    ? `Disarming Page ${disarmProgress.done} of ${disarmProgress.total}…`
                    : "Disarm & Open Safe Copy"}
                </span>
              </button>

              {senderEmail && (
                <button
                  type="button"
                  onClick={() => onTrustSenderEmail(senderEmail)}
                  className="px-3 py-2 bg-[#0c1f33] hover:bg-[#16304a] text-[#fffaf3] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <UserCheck className="w-3.5 h-3.5 text-[#c4a265]" />
                  <span>Trust {senderEmail} &amp; Open</span>
                </button>
              )}

              {senderDomain && (
                <button
                  type="button"
                  onClick={() => onTrustSenderDomain(senderDomain)}
                  className="px-3 py-2 bg-[#ede6d9] hover:bg-[#dfd6c7] border border-[#cfc4b3] text-[#1c1915] text-xs font-semibold cursor-pointer"
                >
                  Trust @{senderDomain}
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onApproveOnce}
                className="px-3 py-1.5 bg-[#fffaf3] hover:bg-[#ede6d9] border border-[#cfc4b3] text-[#1c1915] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5 text-[#6b6459]" />
                <span>Open Original Anyway</span>
              </button>
              <button
                type="button"
                onClick={onCloseDocument}
                className="px-3 py-1.5 text-[#6b6459] hover:text-[#1c1915] text-xs font-medium cursor-pointer"
              >
                Close File
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
