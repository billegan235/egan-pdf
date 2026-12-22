import React, { useState } from "react";
import {
  AlertTriangle,
  ExternalLink,
  Link2,
  Loader2,
  Plus,
  Shield,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  X,
} from "lucide-react";
import { classifyLinkDestination } from "../lib/pdfLinks";
import type { PdfSecurityReport } from "../lib/pdfSecurityScanner";
import {
  addTrustedEntry,
  extractEmailDomain,
  removeTrustedDomain,
  removeTrustedEmail,
  type PdfSafetySettings,
  type TrustedSenderMatch,
} from "../lib/trustedSendersStore";

interface PdfSafetyModalProps {
  settings: PdfSafetySettings;
  documentName?: string;
  report?: PdfSecurityReport | null;
  trustedMatch: TrustedSenderMatch;
  isDisarming: boolean;
  disarmProgress: { done: number; total: number } | null;
  onUpdateSettings: (next: PdfSafetySettings) => void;
  onDisarm?: () => void;
  onOpenLink?: (url: string, suspicious: boolean, reason?: string) => void;
  onClose: () => void;
}

export const PdfSafetyModal: React.FC<PdfSafetyModalProps> = ({
  settings,
  documentName,
  report,
  trustedMatch,
  isDisarming,
  disarmProgress,
  onUpdateSettings,
  onDisarm,
  onOpenLink,
  onClose,
}) => {
  const [entryInput, setEntryInput] = useState("");
  const [entryError, setEntryError] = useState<string | null>(null);

  const senderEmail = report?.provenance?.senderEmail;
  const senderDomain = extractEmailDomain(senderEmail);

  const handleAddEntry = (e: React.FormEvent) => {
    e.preventDefault();
    const res = addTrustedEntry(settings, entryInput);
    if (res.error) {
      setEntryError(res.error);
      return;
    }
    setEntryError(null);
    setEntryInput("");
    onUpdateSettings(res.settings);
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#081523]/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-xl max-h-[88vh] flex flex-col bg-[#fffaf3] border border-[#cfc4b3] shadow-2xl overflow-hidden text-[#1c1915]">
        {/* Header */}
        <div className="px-4 py-3 bg-[#0c1f33] border-b border-[#c4a265]/40 flex items-center justify-between text-[#fffaf3]">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#c4a265]" />
            <h2 className="font-egan-display text-sm font-semibold tracking-wide">
              Egan PDF Safety Shield &amp; Trusted Senders
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Safety Shield"
            className="w-8 h-8 bg-[#16304a] hover:bg-[#1e3f60] border border-[#c4a265]/30 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          {/* Verification Mode Toggles */}
          <div className="bg-[#f6f1e8] border border-[#cfc4b3] p-3.5 space-y-3">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#6b6459]">
              Verification Mode Settings
            </div>

            <label className="flex items-start justify-between gap-3 cursor-pointer">
              <div>
                <div className="font-semibold text-[#1c1915]">PDF Safety Verification</div>
                <div className="text-[11px] text-[#6b6459] leading-relaxed">
                  Scan opened and dropped PDFs locally in milliseconds for embedded scripts, launch
                  commands, hidden files, and suspicious links.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.verificationEnabled}
                onClick={() =>
                  onUpdateSettings({
                    ...settings,
                    verificationEnabled: !settings.verificationEnabled,
                  })
                }
                className={`w-11 h-6 shrink-0 border transition relative cursor-pointer ${
                  settings.verificationEnabled
                    ? "bg-[#2f5d50] border-[#2f5d50]"
                    : "bg-[#d9d0c2] border-[#bcae9a]"
                }`}
              >
                <span
                  className={`block w-4 h-4 bg-[#fffaf3] shadow transition-transform mt-0.5 ${
                    settings.verificationEnabled ? "translate-x-5.5" : "translate-x-1"
                  }`}
                />
              </button>
            </label>

            <label className="flex items-start justify-between gap-3 pt-2 border-t border-[#d9d0c2] cursor-pointer">
              <div>
                <div className="font-semibold text-[#1c1915]">
                  Pause High-Risk Files from Unknown Senders
                </div>
                <div className="text-[11px] text-[#6b6459] leading-relaxed">
                  Show a warning gate asking to Disarm or Trust Sender before displaying high-risk
                  PDFs. Trusted senders bypass the gate with a subtle indicator.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.quarantineHighRisk}
                disabled={!settings.verificationEnabled}
                onClick={() =>
                  onUpdateSettings({
                    ...settings,
                    quarantineHighRisk: !settings.quarantineHighRisk,
                  })
                }
                className={`w-11 h-6 shrink-0 border transition relative cursor-pointer disabled:opacity-45 ${
                  settings.quarantineHighRisk
                    ? "bg-[#2f5d50] border-[#2f5d50]"
                    : "bg-[#d9d0c2] border-[#bcae9a]"
                }`}
              >
                <span
                  className={`block w-4 h-4 bg-[#fffaf3] shadow transition-transform mt-0.5 ${
                    settings.quarantineHighRisk ? "translate-x-5.5" : "translate-x-1"
                  }`}
                />
              </button>
            </label>
          </div>

          {/* Current Document Report */}
          {documentName && report && (
            <div className="bg-[#f6f1e8] border border-[#cfc4b3] p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#6b6459]">
                    Current Document Inspection
                  </div>
                  <div className="font-semibold text-[#0c1f33] truncate">{documentName}</div>
                  <div className="text-[11px] text-[#6b6459]">
                    Source: {report.provenance?.sourceLabel || "Local File"}
                    {senderEmail ? ` · Sender: ${senderEmail}` : ""}
                  </div>
                </div>
                <span
                  className={`px-2 py-0.5 text-[11px] font-semibold border inline-flex items-center gap-1 shrink-0 ${
                    report.disarmed
                      ? "bg-[#ebf3ef] border-[#2f5d50]/40 text-[#2f5d50]"
                      : trustedMatch.trusted
                        ? "bg-[#f4f1e6] border-[#c4a265] text-[#2f5d50]"
                        : report.riskLevel === "high"
                          ? "bg-[#f9ecea] border-[#8f3d32]/40 text-[#8f3d32]"
                          : report.riskLevel === "caution"
                            ? "bg-[#fbf3e2] border-[#c4a265] text-[#5c4316]"
                            : "bg-[#ebf3ef] border-[#2f5d50]/40 text-[#2f5d50]"
                  }`}
                >
                  {report.disarmed ? (
                    <>
                      <ShieldCheck className="w-3.5 h-3.5" /> Disarmed Safe Copy
                    </>
                  ) : trustedMatch.trusted ? (
                    <>
                      <UserCheck className="w-3.5 h-3.5" /> Trusted ({trustedMatch.ruleLabel})
                    </>
                  ) : report.riskLevel === "high" ? (
                    <>
                      <ShieldAlert className="w-3.5 h-3.5" /> High Risk
                    </>
                  ) : report.riskLevel === "caution" ? (
                    <>
                      <AlertTriangle className="w-3.5 h-3.5" /> Caution
                    </>
                  ) : (
                    <>
                      <Shield className="w-3.5 h-3.5" /> Clean / Safe
                    </>
                  )}
                </span>
              </div>

              {report.findings.length === 0 ? (
                <div className="text-[11px] text-[#2f5d50] bg-[#fffaf3] border border-[#d9d0c2] p-2.5">
                  No scripts, launch actions, embedded payloads, or suspicious links were found.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {report.findings.map((f, idx) => (
                    <div
                      key={`${f.code}-${idx}`}
                      className="bg-[#fffaf3] border border-[#d9d0c2] p-2 flex items-start gap-2"
                    >
                      <span
                        className={`px-1.5 py-0.5 text-[10px] font-bold uppercase shrink-0 ${
                          f.severity === "high"
                            ? "bg-[#8f3d32] text-[#fffaf3]"
                            : f.severity === "caution"
                              ? "bg-[#c4a265] text-[#0c1f33]"
                              : "bg-[#ede6d9] text-[#6b6459]"
                        }`}
                      >
                        {f.severity}
                      </span>
                      <div className="min-w-0">
                        <div className="font-semibold text-[#1c1915]">
                          {f.title}
                          {f.count && f.count > 1 ? ` (${f.count}×)` : ""}
                        </div>
                        <div className="text-[11px] text-[#6b6459]">{f.detail}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {report.links.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[11px] font-semibold text-[#6b6459] flex items-center gap-1">
                    <Link2 className="w-3.5 h-3.5" />
                    <span>Embedded Links ({report.links.length})</span>
                  </div>
                  <div className="bg-[#fffaf3] border border-[#d9d0c2] p-2 max-h-28 overflow-y-auto space-y-1.5">
                    {report.links.map((lnk, i) => {
                      const cls = classifyLinkDestination(lnk.url);
                      return (
                        <div
                          key={`${lnk.url}-${i}`}
                          className="text-[11px] flex items-start justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <span
                              className={`font-mono break-all select-text ${
                                lnk.suspicious || !cls.allowed
                                  ? "text-[#8f3d32] font-semibold"
                                  : "text-[#1c1915]"
                              }`}
                            >
                              {lnk.url}
                            </span>
                            {lnk.reason && (
                              <span className="ml-1.5 text-[10px] text-[#8f3d32]">— {lnk.reason}</span>
                            )}
                          </div>
                          {cls.allowed && onOpenLink ? (
                            <button
                              type="button"
                              onClick={() => onOpenLink(cls.normalizedUrl, lnk.suspicious || cls.suspicious, lnk.reason || cls.reason)}
                              className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 bg-[#f6f1e8] hover:bg-[#ede6d9] border border-[#cfc4b3] text-[#0c1f33] text-[10px] font-semibold cursor-pointer"
                            >
                              <span>Open</span>
                              <ExternalLink className="w-2.5 h-2.5" />
                            </button>
                          ) : !cls.allowed ? (
                            <span className="shrink-0 px-1.5 py-0.5 bg-[#f9ecea] border border-[#8f3d32]/30 text-[#8f3d32] text-[10px] font-semibold">
                              Blocked
                            </span>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {onDisarm && !report.hasInvalidHeader && !report.disarmed && (
                  <button
                    type="button"
                    onClick={onDisarm}
                    disabled={isDisarming}
                    className="px-3 py-1.5 bg-[#2f5d50] hover:bg-[#244a3f] disabled:opacity-60 text-[#fffaf3] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {isDisarming && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>
                      {isDisarming && disarmProgress
                        ? `Disarming ${disarmProgress.done}/${disarmProgress.total}…`
                        : "Disarm & Rebuild Safe Copy"}
                    </span>
                  </button>
                )}

                {senderEmail && !trustedMatch.trusted && (
                  <>
                    <button
                      type="button"
                      onClick={() => onUpdateSettings(addTrustedEntry(settings, senderEmail).settings)}
                      className="px-3 py-1.5 bg-[#0c1f33] hover:bg-[#16304a] text-[#fffaf3] font-semibold cursor-pointer"
                    >
                      Trust {senderEmail}
                    </button>
                    {senderDomain && (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateSettings(addTrustedEntry(settings, senderDomain).settings)
                        }
                        className="px-3 py-1.5 bg-[#fffaf3] hover:bg-[#ede6d9] border border-[#cfc4b3] text-[#1c1915] font-semibold cursor-pointer"
                      >
                        Trust @{senderDomain}
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          )}

          {/* Trusted Senders & Domains Manager */}
          <div className="bg-[#f6f1e8] border border-[#cfc4b3] p-3.5 space-y-2.5">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#6b6459]">
                Trusted Senders &amp; Domains
              </div>
              <p className="text-[11px] text-[#6b6459] mt-0.5">
                Add a colleague, lender, or title company email or domain so their signed PDFs and
                fillable forms skip high-risk warning gates.
              </p>
            </div>

            <form onSubmit={handleAddEntry} className="flex gap-1.5">
              <input
                type="text"
                value={entryInput}
                onChange={(e) => {
                  setEntryInput(e.target.value);
                  if (entryError) setEntryError(null);
                }}
                placeholder="processor@lender.com or @titlecompany.com"
                className="flex-1 h-9 px-2.5 bg-[#fffaf3] border border-[#cfc4b3] text-xs text-[#1c1915] placeholder:text-[#6b6459]"
              />
              <button
                type="submit"
                className="h-9 px-3 bg-[#0c1f33] hover:bg-[#16304a] text-[#fffaf3] font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-[#c4a265]" />
                <span>Add</span>
              </button>
            </form>

            {entryError && <div className="text-[11px] text-[#8f3d32]">{entryError}</div>}

            {settings.trustedEmails.length === 0 && settings.trustedDomains.length === 0 ? (
              <div className="text-[11px] text-[#6b6459] bg-[#fffaf3] border border-[#d9d0c2] p-2.5">
                No trusted senders saved yet.
              </div>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {settings.trustedEmails.map((email) => (
                  <span
                    key={email}
                    className="inline-flex items-center gap-1.5 px-2 py-1 bg-[#fffaf3] border border-[#cfc4b3] text-[11px] font-medium text-[#1c1915]"
                  >
                    <UserCheck className="w-3 h-3 text-[#2f5d50]" />
                    <span>{email}</span>
                    <button
                      type="button"
                      onClick={() => onUpdateSettings(removeTrustedEmail(settings, email))}
                      aria-label={`Remove ${email}`}
                      className="text-[#6b6459] hover:text-[#8f3d32] cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
                {settings.trustedDomains.map((domain) => (
                  <span
                    key={domain}
                    className="inline-flex items-center gap-1.5 px-2 py-1 bg-[#fffaf3] border border-[#c4a265] text-[11px] font-medium text-[#0c1f33]"
                  >
                    <UserCheck className="w-3 h-3 text-[#a67c3d]" />
                    <span>@{domain}</span>
                    <button
                      type="button"
                      onClick={() => onUpdateSettings(removeTrustedDomain(settings, domain))}
                      aria-label={`Remove ${domain}`}
                      className="text-[#6b6459] hover:text-[#8f3d32] cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
