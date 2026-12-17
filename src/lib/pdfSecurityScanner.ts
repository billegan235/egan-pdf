export type SecurityRiskLevel = "safe" | "caution" | "high";

export type SecurityFindingCode =
  | "invalid_header"
  | "double_extension"
  | "javascript"
  | "launch_action"
  | "open_action"
  | "embedded_file"
  | "rich_media"
  | "xfa_form"
  | "submit_form"
  | "remote_goto"
  | "suspicious_uri"
  | "external_uri"
  | "digital_signature"
  | "interactive_form";

export interface SecurityFinding {
  code: SecurityFindingCode;
  severity: "high" | "caution" | "info";
  title: string;
  detail: string;
  count?: number;
}

export interface ExtractedPdfLink {
  url: string;
  host: string;
  suspicious: boolean;
  severity: "high" | "caution" | "info";
  reason?: string;
}

export interface OpenProvenance {
  sourceLabel?: string;
  senderEmail?: string;
  senderName?: string;
}

export interface PdfSecurityReport {
  riskLevel: SecurityRiskLevel;
  findings: SecurityFinding[];
  links: ExtractedPdfLink[];
  hasActiveThreats: boolean;
  hasInvalidHeader: boolean;
  hasInteractiveForms: boolean;
  hasDigitalSignatures: boolean;
  disarmed?: boolean;
  scannedAt: number;
  provenance?: OpenProvenance;
}

const MAX_FULL_SCAN_BYTES = 12 * 1024 * 1024;
const BOUNDED_CHUNK_BYTES = 6 * 1024 * 1024;
const MAX_EXTRACTED_LINKS = 25;

const OFFICIAL_SAFE_DOMAINS = [
  "zoom.us",
  "zoom.com",
  "docusign.com",
  "docusign.net",
  "adobe.com",
  "microsoft.com",
  "office.com",
  "live.com",
  "sharepoint.com",
  "onedrive.com",
  "dropbox.com",
  "icemortgagetechnology.com",
  "elliemae.com",
  "google.com",
  "billegan.com",
  "eganfinancialgroup.com",
];

const BRAND_IMPERSONATION_KEYWORDS = [
  "zoom",
  "docusign",
  "adobe",
  "microsoft",
  "office365",
  "onedrive",
  "sharepoint",
  "dropbox",
  "encompass",
];

const URL_SHORTENER_DOMAINS = [
  "bit.ly",
  "tinyurl.com",
  "t.co",
  "cutt.ly",
  "rb.gy",
  "is.gd",
  "ow.ly",
  "shorturl.at",
  "rebrand.ly",
  "tiny.cc",
  "goo.gl",
];

const DOUBLE_EXT_RE =
  /\.(exe|scr|bat|cmd|com|msi|vbs|vbe|js|jse|wsf|ps1|dmg|pkg|app|command|sh|hta|lnk|iso|zip)\.pdf$/i;
const TRAILING_EXEC_EXT_RE =
  /\.pdf\.(exe|scr|bat|cmd|msi|dmg|pkg|app|command|sh|zip|html?)$/i;

const DANGEROUS_SCHEME_RE =
  /^(?:javascript|vbscript|file|smb|ms-msdt|search-ms|zoommtg|cmd|powershell|data):/i;
const INSTALLER_EXT_RE =
  /\.(?:exe|dmg|pkg|msi|zip|rar|iso|bat|cmd|sh|ps1|scr|command|apk)$/i;
const HARMLESS_OPEN_DEST_RE =
  /^\[\s*\d+\s+\d+\s+R\s*\/(?:XYZ|Fit|FitH|FitV|FitR|FitB|FitBH|FitBV)\b/;

function isDomainInList(host: string, list: string[]): boolean {
  const normalized = host.toLowerCase().replace(/\.+$/, "");
  if (!normalized) return false;
  return list.some((domain) => normalized === domain || normalized.endsWith(`.${domain}`));
}

function detectDisguisedFileKind(bytes: Uint8Array, headerStr: string): string {
  if (bytes.byteLength === 0) return "Empty file (0 bytes)";
  if (bytes[0] === 0x4d && bytes[1] === 0x5a) return "Windows executable (.exe / DLL)";
  if (
    bytes.byteLength >= 4 &&
    bytes[0] === 0x7f &&
    bytes[1] === 0x45 &&
    bytes[2] === 0x4c &&
    bytes[3] === 0x46
  ) {
    return "Linux ELF executable";
  }
  if (
    bytes.byteLength >= 4 &&
    ((bytes[0] === 0xfe && bytes[1] === 0xed && bytes[2] === 0xfa && (bytes[3] === 0xce || bytes[3] === 0xcf)) ||
      (bytes[0] === 0xcf && bytes[1] === 0xfa && bytes[2] === 0xed && bytes[3] === 0xfe) ||
      (bytes[0] === 0xce && bytes[1] === 0xfa && bytes[2] === 0xed && bytes[3] === 0xfe) ||
      (bytes[0] === 0xca && bytes[1] === 0xfe && bytes[2] === 0xba && bytes[3] === 0xbe))
  ) {
    return "macOS executable / universal binary";
  }
  if (bytes.byteLength >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    return "ZIP archive or compressed container";
  }
  const trimmed = headerStr.trimStart().toLowerCase();
  if (
    trimmed.startsWith("<!doctype") ||
    trimmed.startsWith("<html") ||
    trimmed.startsWith("<script") ||
    trimmed.startsWith("<svg")
  ) {
    return "HTML / script webpage pretending to be a PDF";
  }
  return "Unknown or corrupted non-PDF file";
}

/** Normalizes `#XX` hex-escaped PDF name tokens (e.g. `/J#53` -> `/JS`) without altering binary streams. */
function normalizePdfNameHexEscapes(rawText: string): string {
  return rawText.replace(/\/[A-Za-z0-9]*#[0-9A-Fa-f]{2}[A-Za-z0-9#]*/g, (token) =>
    token.replace(/#([0-9A-Fa-f]{2})/g, (full, hex: string) => {
      const code = Number.parseInt(hex, 16);
      if (code >= 0x21 && code <= 0x7e) {
        return String.fromCharCode(code);
      }
      return full;
    })
  );
}

function unescapePdfLiteralUri(raw: string): string {
  return raw
    .replace(/\\([()\\])/g, "$1")
    .replace(/\\r/g, "\r")
    .replace(/\\n/g, "\n")
    .replace(/\\t/g, "\t")
    .replace(/\\([0-7]{1,3})/g, (_, oct: string) => String.fromCharCode(Number.parseInt(oct, 8)))
    .trim();
}

function decodePdfHexUri(hexRaw: string): string {
  const clean = hexRaw.replace(/\s+/g, "");
  if (clean.length < 2) return "";
  const padded = clean.length % 2 === 1 ? `${clean}0` : clean;
  const outBytes: number[] = [];
  for (let i = 0; i < padded.length; i += 2) {
    const b = Number.parseInt(padded.slice(i, i + 2), 16);
    if (!Number.isNaN(b)) outBytes.push(b);
  }
  if (outBytes.length >= 2 && outBytes[0] === 0xfe && outBytes[1] === 0xff) {
    let utf16 = "";
    for (let i = 2; i + 1 < outBytes.length; i += 2) {
      utf16 += String.fromCharCode((outBytes[i] << 8) | outBytes[i + 1]);
    }
    return utf16.trim();
  }
  return String.fromCharCode(...outBytes).replace(/\0/g, "").trim();
}

function classifyExtractedLink(rawUrl: string): ExtractedPdfLink | null {
  const url = rawUrl.replace(/[\r\n\0]+/g, "").trim();
  if (!url) return null;

  if (DANGEROUS_SCHEME_RE.test(url)) {
    const scheme = url.split(":")[0] || "unknown";
    return {
      url,
      host: scheme.toLowerCase(),
      suspicious: true,
      severity: "high",
      reason: `Dangerous action URI scheme (${scheme}:)`,
    };
  }

  if (/^(?:mailto|tel):/i.test(url)) {
    const afterColon = url.split(":")[1] || "";
    const host = afterColon.includes("@") ? afterColon.split("@")[1] || afterColon : afterColon;
    return {
      url,
      host: host.toLowerCase(),
      suspicious: false,
      severity: "info",
    };
  }

  let parsed: URL | null = null;
  try {
    const withProto = /^https?:\/\//i.test(url) ? url : /^www\./i.test(url) ? `https://${url}` : url;
    parsed = new URL(withProto);
  } catch {
    return {
      url,
      host: url.slice(0, 60),
      suspicious: false,
      severity: "info",
    };
  }

  const host = parsed.hostname.toLowerCase();
  const pathname = (parsed.pathname || "").toLowerCase();

  if (INSTALLER_EXT_RE.test(pathname)) {
    return {
      url,
      host,
      suspicious: true,
      severity: "high",
      reason: "Links directly to a downloadable installer or archive",
    };
  }

  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host.includes(":")) {
    return {
      url,
      host,
      suspicious: true,
      severity: "high",
      reason: "Points to a raw IP address instead of a named domain",
    };
  }

  if (host.split(".").some((label) => label.startsWith("xn--"))) {
    return {
      url,
      host,
      suspicious: true,
      severity: "high",
      reason: "Uses punycode lookalike domain encoding (xn--)",
    };
  }

  if (
    !isDomainInList(host, OFFICIAL_SAFE_DOMAINS) &&
    BRAND_IMPERSONATION_KEYWORDS.some((kw) => host.includes(kw))
  ) {
    return {
      url,
      host,
      suspicious: true,
      severity: "high",
      reason: "Possible impersonation domain (common in Zoom / DocuSign scams)",
    };
  }

  if (isDomainInList(host, URL_SHORTENER_DOMAINS)) {
    return {
      url,
      host,
      suspicious: true,
      severity: "caution",
      reason: "URL shortener hides final destination",
    };
  }

  return {
    url,
    host,
    suspicious: false,
    severity: "info",
  };
}

function countMatches(text: string, regex: RegExp): number {
  let count = 0;
  regex.lastIndex = 0;
  while (regex.exec(text) !== null) {
    count += 1;
    if (count >= 50) break;
  }
  return count;
}

export function createDisarmedReport(provenance?: OpenProvenance): PdfSecurityReport {
  return {
    riskLevel: "safe",
    findings: [],
    links: [],
    hasActiveThreats: false,
    hasInvalidHeader: false,
    hasInteractiveForms: false,
    hasDigitalSignatures: false,
    disarmed: true,
    scannedAt: Date.now(),
    ...(provenance ? { provenance } : {}),
  };
}

const RISK_RANK: Record<SecurityRiskLevel, number> = {
  safe: 0,
  caution: 1,
  high: 2,
};

export function mergeSecurityReports(
  existing: PdfSecurityReport | null | undefined,
  incoming: PdfSecurityReport
): PdfSecurityReport {
  if (!existing || existing.disarmed) {
    return incoming;
  }
  const findingsMap = new Map<string, SecurityFinding>();
  for (const f of [...existing.findings, ...incoming.findings]) {
    const key = `${f.code}:${f.title}`;
    if (!findingsMap.has(key)) findingsMap.set(key, f);
  }
  const linksMap = new Map<string, ExtractedPdfLink>();
  for (const l of [...existing.links, ...incoming.links]) {
    if (!linksMap.has(l.url) && linksMap.size < MAX_EXTRACTED_LINKS) {
      linksMap.set(l.url, l);
    }
  }
  const riskLevel =
    RISK_RANK[incoming.riskLevel] >= RISK_RANK[existing.riskLevel]
      ? incoming.riskLevel
      : existing.riskLevel;

  return {
    riskLevel,
    findings: Array.from(findingsMap.values()),
    links: Array.from(linksMap.values()),
    hasActiveThreats: existing.hasActiveThreats || incoming.hasActiveThreats,
    hasInvalidHeader: existing.hasInvalidHeader || incoming.hasInvalidHeader,
    hasInteractiveForms: existing.hasInteractiveForms || incoming.hasInteractiveForms,
    hasDigitalSignatures: existing.hasDigitalSignatures || incoming.hasDigitalSignatures,
    scannedAt: Date.now(),
    provenance: incoming.provenance ?? existing.provenance,
  };
}

export function scanPdfSecurity(
  bytes: Uint8Array,
  filename: string,
  provenance?: OpenProvenance
): PdfSecurityReport {
  const findings: SecurityFinding[] = [];
  const links: ExtractedPdfLink[] = [];
  const seenUrls = new Set<string>();
  const cleanName = (filename || "").trim();

  if (DOUBLE_EXT_RE.test(cleanName) || TRAILING_EXEC_EXT_RE.test(cleanName)) {
    findings.push({
      code: "double_extension",
      severity: "high",
      title: "Suspicious Double File Extension",
      detail: `The filename "${cleanName}" combines an executable/archive extension with .pdf, a classic malware disguise.`,
    });
  }

  const decoder = new TextDecoder("latin1");
  const headSlice = bytes.subarray(0, Math.min(1024, bytes.byteLength));
  const headStr = decoder.decode(headSlice);
  const hasPdfHeader = bytes.byteLength >= 5 && headStr.includes("%PDF-");

  if (!hasPdfHeader) {
    const disguisedAs = detectDisguisedFileKind(bytes, headStr);
    findings.push({
      code: "invalid_header",
      severity: "high",
      title: "Not a Valid PDF File",
      detail: `Missing %PDF- file signature. File appears to be: ${disguisedAs}.`,
    });
    return {
      riskLevel: "high",
      findings,
      links,
      hasActiveThreats: true,
      hasInvalidHeader: true,
      hasInteractiveForms: false,
      hasDigitalSignatures: false,
      scannedAt: Date.now(),
      ...(provenance ? { provenance } : {}),
    };
  }

  let rawText: string;
  if (bytes.byteLength <= MAX_FULL_SCAN_BYTES) {
    rawText = decoder.decode(bytes);
  } else {
    const first = decoder.decode(bytes.subarray(0, BOUNDED_CHUNK_BYTES));
    const last = decoder.decode(bytes.subarray(bytes.byteLength - BOUNDED_CHUNK_BYTES));
    rawText = `${first}\n${last}`;
  }

  const normalized = normalizePdfNameHexEscapes(rawText);

  const jsCount = countMatches(
    normalized,
    /\/JavaScript(?![A-Za-z0-9_])|\/JS(?=\s*(?:\(|<|\d+\s+\d+\s+R\b))/g
  );
  if (jsCount > 0) {
    findings.push({
      code: "javascript",
      severity: "high",
      title: "Embedded PDF JavaScript",
      detail: "Contains embedded JavaScript actions. Disarming strips all scripts completely.",
      count: jsCount,
    });
  }

  const launchCount = countMatches(
    normalized,
    /\/S\s*\/Launch(?![A-Za-z0-9_])|\/Launch(?=\s*(?:<<|\d+\s+\d+\s+R\b))/g
  );
  if (launchCount > 0) {
    findings.push({
      code: "launch_action",
      severity: "high",
      title: "System Launch Command",
      detail: "Contains /Launch actions designed to run an external program or command.",
      count: launchCount,
    });
  }

  const embeddedCount = countMatches(
    normalized,
    /\/EmbeddedFile(?![A-Za-z0-9_])|\/EmbeddedFiles(?=\s*(?:<<|\d+\s+\d+\s+R\b))|\/Filespec(?![A-Za-z0-9_])/g
  );
  if (embeddedCount > 0) {
    findings.push({
      code: "embedded_file",
      severity: "high",
      title: "Hidden Embedded Attachment",
      detail: "Contains an embedded file payload inside the PDF wrapper.",
      count: embeddedCount,
    });
  }

  const richMediaCount = countMatches(normalized, /\/RichMedia(?![A-Za-z0-9_])/g);
  if (richMediaCount > 0) {
    findings.push({
      code: "rich_media",
      severity: "high",
      title: "Embedded Rich Media",
      detail: "Contains legacy Flash or RichMedia active container objects.",
      count: richMediaCount,
    });
  }

  const submitFormCount = countMatches(normalized, /\/SubmitForm(?![A-Za-z0-9_])/g);
  if (submitFormCount > 0) {
    findings.push({
      code: "submit_form",
      severity: "high",
      title: "External Form Submission Trigger",
      detail: "Configured to transmit form data silently to an external URL.",
      count: submitFormCount,
    });
  }

  const remoteGotoCount = countMatches(normalized, /\/GoTo[RE](?![A-Za-z0-9_])/g);
  if (remoteGotoCount > 0) {
    findings.push({
      code: "remote_goto",
      severity: "high",
      title: "Remote / Embedded Cross-File Jump",
      detail: "References an external remote file (/GoToR or /GoToE) on open or click.",
      count: remoteGotoCount,
    });
  }

  let suspiciousOpenActionCount = 0;
  const openActionRe = /\/OpenAction\s*([\s\S]{0,160})/g;
  let oaMatch: RegExpExecArray | null;
  while ((oaMatch = openActionRe.exec(normalized)) !== null) {
    const rhs = (oaMatch[1] || "").trimStart();
    if (!HARMLESS_OPEN_DEST_RE.test(rhs)) {
      suspiciousOpenActionCount += 1;
      if (suspiciousOpenActionCount >= 20) break;
    }
  }
  if (suspiciousOpenActionCount > 0) {
    findings.push({
      code: "open_action",
      severity: "caution",
      title: "Auto-Run Action on Document Open",
      detail: "Triggers an automatic action other than standard page zoom when opened.",
      count: suspiciousOpenActionCount,
    });
  }

  const xfaCount = countMatches(normalized, /\/XFA(?=\s*(?:\[|\d+\s+\d+\s+R\b))/g);
  if (xfaCount > 0) {
    findings.push({
      code: "xfa_form",
      severity: "caution",
      title: "Dynamic XML (XFA) Form",
      detail: "Contains legacy XFA scripting structures often excluded by modern safe viewers.",
      count: xfaCount,
    });
  }

  const uriRe =
    /\/URI\s*(?:\(((?:\\.|[^()\\]|\([^()]*\)){1,500})\)|<([0-9A-Fa-f\s]{2,1000})>)/g;
  let uriMatch: RegExpExecArray | null;
  while ((uriMatch = uriRe.exec(normalized)) !== null && links.length < MAX_EXTRACTED_LINKS) {
    const rawCandidate = uriMatch[1]
      ? unescapePdfLiteralUri(uriMatch[1])
      : uriMatch[2]
        ? decodePdfHexUri(uriMatch[2])
        : "";
    if (!rawCandidate) continue;
    const classified = classifyExtractedLink(rawCandidate);
    if (!classified || seenUrls.has(classified.url)) continue;
    seenUrls.add(classified.url);
    links.push(classified);
  }

  const suspiciousLinks = links.filter((l) => l.suspicious);
  if (suspiciousLinks.length > 0) {
    const hasHighLink = suspiciousLinks.some((l) => l.severity === "high");
    findings.push({
      code: "suspicious_uri",
      severity: hasHighLink ? "high" : "caution",
      title: hasHighLink ? "Suspicious Link or Impersonation URL" : "Shortened External Link",
      detail: suspiciousLinks[0].reason || "Contains suspicious clickable URL(s).",
      count: suspiciousLinks.length,
    });
  } else if (links.length > 0) {
    findings.push({
      code: "external_uri",
      severity: "info",
      title: `${links.length} Standard External Link${links.length === 1 ? "" : "s"}`,
      detail: "Clickable web links appear to use normal domains.",
      count: links.length,
    });
  }

  const hasDigitalSignatures =
    /\/ByteRange\s*\[/.test(normalized) &&
    (/\/SubFilter\s*\/(?:adbe\.pkcs7|ETSI\.CAdES|adbe\.x509)/i.test(normalized) ||
      /\/Type\s*\/Sig(?![A-Za-z0-9_])/.test(normalized) ||
      /\/Sig(?![A-Za-z0-9_])/.test(normalized));
  if (hasDigitalSignatures) {
    findings.push({
      code: "digital_signature",
      severity: "info",
      title: "Cryptographic Digital Signature Detected",
      detail:
        "Contains existing digital certificate signatures. Disarming strips certificate verification data while keeping the visible signature marks intact.",
    });
  }

  const hasInteractiveForms = /\/AcroForm(?=\s*(?:<<|\d+\s+\d+\s+R\b))/.test(normalized);
  if (hasInteractiveForms) {
    findings.push({
      code: "interactive_form",
      severity: "info",
      title: "Interactive Fillable Form Fields",
      detail: "Contains AcroForm fields. Disarming converts fillable fields into flat page graphics.",
    });
  }

  const riskLevel: SecurityRiskLevel = findings.some((f) => f.severity === "high")
    ? "high"
    : findings.some((f) => f.severity === "caution")
      ? "caution"
      : "safe";

  const hasActiveThreats = findings.some(
    (f) => f.severity === "high" || f.severity === "caution"
  );

  return {
    riskLevel,
    findings,
    links,
    hasActiveThreats,
    hasInvalidHeader: false,
    hasInteractiveForms,
    hasDigitalSignatures,
    scannedAt: Date.now(),
    ...(provenance ? { provenance } : {}),
  };
}
