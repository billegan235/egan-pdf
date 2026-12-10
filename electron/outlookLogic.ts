import crypto from "node:crypto";
import path from "node:path";
import type { OutlookAttachmentItem } from "./types";

// Public Microsoft Entra ID application identifiers (not secrets) for Egan Financial Group M365 sign-in.
export const DEFAULT_ENTRA_TENANT_ID = "529bada3-f259-4c19-bc48-3da78a2d9674";
export const DEFAULT_ENTRA_CLIENT_ID = "566182af-5c5c-4f37-9edd-d25c6ba579e7";

export const OUTLOOK_READWRITE_SCOPES = "offline_access User.Read Mail.ReadWrite";
export const OUTLOOK_READONLY_SCOPES = "offline_access User.Read Mail.Read";

const SUPPORTED_DOC_EXTENSIONS = new Set([
  ".pdf",
  ".docx",
  ".doc",
  ".rtf",
  ".txt",
  ".jpg",
  ".jpeg",
  ".png",
  ".heic",
  ".heif",
  ".webp",
  ".tif",
  ".tiff",
  ".bmp",
]);

const SMALL_IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp"]);
const IGNORED_EXTENSIONS = new Set([".ics", ".p7s", ".vcf", ".asc", ".sig"]);

export function base64UrlEncode(buf: Buffer): string {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function generatePkcePair(): {
  state: string;
  codeVerifier: string;
  codeChallenge: string;
} {
  const state = base64UrlEncode(crypto.randomBytes(24));
  const codeVerifier = base64UrlEncode(crypto.randomBytes(32));
  const codeChallenge = base64UrlEncode(crypto.createHash("sha256").update(codeVerifier).digest());
  return { state, codeVerifier, codeChallenge };
}

export function buildOutlookAuthorizeUrl(params: {
  tenantId: string;
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  scopes?: string;
}): string {
  const tenant = encodeURIComponent(params.tenantId.trim() || "organizations");
  const qs = new URLSearchParams({
    client_id: params.clientId.trim(),
    response_type: "code",
    redirect_uri: params.redirectUri,
    response_mode: "query",
    scope: params.scopes || OUTLOOK_READWRITE_SCOPES,
    state: params.state,
    code_challenge: params.codeChallenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  });
  return `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/authorize?${qs.toString()}`;
}

export function sanitizeGraphSearchQuery(rawQuery: string): string {
  return rawQuery
    .replace(/["\\\r\n\t]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
}

export function buildGraphMessagesQueryUrl(query: string, top = 25): {
  url: string;
  usesSearch: boolean;
} {
  const select = "id,subject,from,receivedDateTime,hasAttachments,bodyPreview";
  const clampedTop = Math.max(1, Math.min(50, Math.round(top)));
  const cleaned = sanitizeGraphSearchQuery(query);

  if (!cleaned) {
    // Do NOT combine $filter=hasAttachments eq true with $orderby=receivedDateTime desc
    // because Exchange Online rejects that combination with 400 InefficientFilter.
    const qs = new URLSearchParams({
      $orderby: "receivedDateTime desc",
      $top: String(Math.max(clampedTop, 50)),
      $select: select,
    });
    return {
      url: `https://graph.microsoft.com/v1.0/me/messages?${qs.toString()}`,
      usesSearch: false,
    };
  }

  // Microsoft Graph does not allow $filter or $orderby alongside $search; include hasAttachments:true in KQL
  const kql = `${cleaned} hasAttachments:true`;
  const qs = new URLSearchParams({
    $search: `"${kql}"`,
    $top: String(clampedTop),
    $select: select,
  });
  return {
    url: `https://graph.microsoft.com/v1.0/me/messages?${qs.toString()}`,
    usesSearch: true,
  };
}

export function isUsefulDocumentAttachment(att: {
  name?: string;
  contentType?: string;
  isInline?: boolean;
  size?: number;
}): boolean {
  const name = (att.name || "").trim();
  if (!name) return false;
  const ext = path.extname(name).toLowerCase();
  if (IGNORED_EXTENSIONS.has(ext)) return false;

  // Filter out email signature logo graphics (inline images or tiny image icons < 12 KB)
  if (att.isInline) return false;
  if (SMALL_IMAGE_EXTENSIONS.has(ext) && typeof att.size === "number" && att.size < 12 * 1024) {
    return false;
  }

  if (SUPPORTED_DOC_EXTENSIONS.has(ext)) return true;
  const ct = (att.contentType || "").toLowerCase();
  return ct === "application/pdf" || ct.startsWith("image/");
}

export function dedupeOutlookAttachments(
  items: OutlookAttachmentItem[]
): OutlookAttachmentItem[] {
  const seen = new Set<string>();
  const deduped: OutlookAttachmentItem[] = [];

  for (const item of items) {
    const day = (item.receivedDateTime || "").slice(0, 10);
    const key = [
      item.name.trim().toLowerCase(),
      String(item.sizeBytes || 0),
      item.subject.trim().toLowerCase(),
      day,
    ].join("|");

    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(item);
  }

  return deduped;
}

export function formatOutlookAuthError(rawText: string): {
  error: string;
  setupHint?: string;
} {
  if (/AADSTS50011|redirect_uri/i.test(rawText)) {
    return {
      error: "Microsoft Entra needs http://localhost added as a Mobile & desktop redirect URI.",
      setupHint:
        "In entra.microsoft.com → App registrations → your app → Authentication → Add a platform → Mobile and desktop applications → add http://localhost and save (one-time admin setting for the whole team).",
    };
  }
  if (/AADSTS7000218|client_assertion|client_secret/i.test(rawText)) {
    return {
      error:
        "Microsoft Entra needs 'Mobile and desktop applications' (public client) enabled once on this app.",
      setupHint:
        "In entra.microsoft.com → App registrations → your app → Authentication → Add a platform → Mobile and desktop applications → check http://localhost and toggle 'Allow public client flows' ON once for the whole team.",
    };
  }
  if (/AADSTS65001|AADSTS90094|admin approval/i.test(rawText)) {
    return {
      error: "Microsoft 365 requires admin consent for Mail.ReadWrite / Mail.Read on this app.",
      setupHint:
        "In entra.microsoft.com → App registrations → your app → API permissions → click 'Grant admin consent' for Delegated User.Read and Mail.ReadWrite.",
    };
  }
  return { error: rawText.slice(0, 320) || "Microsoft sign-in failed." };
}
