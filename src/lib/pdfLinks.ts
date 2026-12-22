export interface PdfPageLink {
  id: string;
  kind: "external" | "internal";
  x: number;
  y: number;
  width: number;
  height: number;
  url?: string;
  targetSourcePageIndex?: number;
  label: string;
  blocked?: boolean;
  suspicious?: boolean;
  warningReason?: string;
}

export interface NormalizedBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LinkClassification {
  allowed: boolean;
  normalizedUrl: string;
  suspicious: boolean;
  reason?: string;
}

const DANGEROUS_SCHEME_RE =
  /^(?:javascript|vbscript|file|smb|ms-msdt|search-ms|zoommtg|cmd|powershell|data):/i;

const INSTALLER_EXT_RE =
  /\.(?:exe|dmg|pkg|msi|zip|rar|iso|bat|cmd|sh|ps1|scr|command|apk)$/i;

const IPV4_HOST_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;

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

function isShortenerHost(host: string): boolean {
  const clean = host.toLowerCase().replace(/\.+$/, "");
  return URL_SHORTENER_DOMAINS.some((d) => clean === d || clean.endsWith(`.${d}`));
}

export function classifyLinkDestination(rawUrl: string): LinkClassification {
  const cleaned = rawUrl.replace(/[\r\n\0]+/g, "").trim();
  if (!cleaned) {
    return {
      allowed: false,
      normalizedUrl: "",
      suspicious: true,
      reason: "Empty link address",
    };
  }

  if (DANGEROUS_SCHEME_RE.test(cleaned)) {
    const scheme = (cleaned.split(":")[0] || "unknown").toLowerCase();
    return {
      allowed: false,
      normalizedUrl: cleaned,
      suspicious: true,
      reason: `Blocked unsafe link scheme (${scheme}:)`,
    };
  }

  if (/^(?:mailto|tel):/i.test(cleaned)) {
    return {
      allowed: true,
      normalizedUrl: cleaned,
      suspicious: false,
    };
  }

  const candidate = /^www\./i.test(cleaned) ? `https://${cleaned}` : cleaned;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return {
      allowed: false,
      normalizedUrl: cleaned,
      suspicious: true,
      reason: "Invalid or unsupported link address",
    };
  }

  const protocol = parsed.protocol.toLowerCase();
  if (protocol !== "https:" && protocol !== "http:") {
    return {
      allowed: false,
      normalizedUrl: cleaned,
      suspicious: true,
      reason: `Unsupported link protocol (${protocol})`,
    };
  }

  const host = parsed.hostname.toLowerCase();
  const pathname = (parsed.pathname || "").toLowerCase();

  if (INSTALLER_EXT_RE.test(pathname)) {
    return {
      allowed: true,
      normalizedUrl: parsed.href,
      suspicious: true,
      reason: "Links directly to a downloadable installer or archive file.",
    };
  }

  if (IPV4_HOST_RE.test(host) || (host.startsWith("[") && host.endsWith("]"))) {
    return {
      allowed: true,
      normalizedUrl: parsed.href,
      suspicious: true,
      reason: "Points to a raw numerical IP address instead of a named website.",
    };
  }

  if (isShortenerHost(host)) {
    return {
      allowed: true,
      normalizedUrl: parsed.href,
      suspicious: true,
      reason: `Uses a shortened link service (${host}) that hides the final destination.`,
    };
  }

  return {
    allowed: true,
    normalizedUrl: parsed.href,
    suspicious: false,
  };
}

function trimTrailingUrlPunctuation(raw: string): string {
  let out = raw;
  while (out.length > 0) {
    const ch = out[out.length - 1];
    if (ch === "." || ch === "," || ch === ";" || ch === ":" || ch === "!" || ch === "?") {
      out = out.slice(0, -1);
      continue;
    }
    if (ch === ")") {
      const opens = (out.match(/\(/g) || []).length;
      const closes = (out.match(/\)/g) || []).length;
      if (closes > opens) {
        out = out.slice(0, -1);
        continue;
      }
    }
    if (ch === "]") {
      const opens = (out.match(/\[/g) || []).length;
      const closes = (out.match(/\]/g) || []).length;
      if (closes > opens) {
        out = out.slice(0, -1);
        continue;
      }
    }
    if (ch === "}") {
      const opens = (out.match(/\{/g) || []).length;
      const closes = (out.match(/\}/g) || []).length;
      if (closes > opens) {
        out = out.slice(0, -1);
        continue;
      }
    }
    break;
  }
  return out;
}

export function extractPlainTextUrls(
  text: string
): Array<{ raw: string; start: number; end: number }> {
  if (!text) return [];
  const results: Array<{ raw: string; start: number; end: number }> = [];
  const re = /(?:https?:\/\/|www\.)[^\s<>"'`]+/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const trimmed = trimTrailingUrlPunctuation(match[0]);
    if (trimmed.length >= 8 && trimmed.includes(".")) {
      results.push({
        raw: trimmed,
        start: match.index,
        end: match.index + trimmed.length,
      });
    }
  }
  return results;
}

export function resolvePdfRectToNormalizedBox(
  rect: number[],
  viewport: {
    convertToViewportRectangle: (r: number[]) => number[];
    width: number;
    height: number;
  }
): NormalizedBox | null {
  if (!Array.isArray(rect) || rect.length < 4) return null;
  if (viewport.width <= 0 || viewport.height <= 0) return null;

  const converted = viewport.convertToViewportRectangle(rect.slice(0, 4));
  if (!Array.isArray(converted) || converted.length < 4) return null;

  const x1 = Math.min(converted[0], converted[2]);
  const x2 = Math.max(converted[0], converted[2]);
  const y1 = Math.min(converted[1], converted[3]);
  const y2 = Math.max(converted[1], converted[3]);

  const left = Math.max(0, Math.min(1, x1 / viewport.width));
  const right = Math.max(0, Math.min(1, x2 / viewport.width));
  const top = Math.max(0, Math.min(1, y1 / viewport.height));
  const bottom = Math.max(0, Math.min(1, y2 / viewport.height));

  const width = right - left;
  const height = bottom - top;
  if (width < 0.002 || height < 0.002) return null;

  return { x: left, y: top, width, height };
}

export function rectsOverlapSignificantly(a: NormalizedBox, b: NormalizedBox): boolean {
  const xOverlap = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const yOverlap = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  const inter = xOverlap * yOverlap;
  if (inter <= 0) return false;
  const areaA = a.width * a.height;
  const areaB = b.width * b.height;
  const minArea = Math.min(areaA, areaB);
  return minArea > 0 && inter / minArea >= 0.35;
}

export function computeTextItemSlicePdfRect(
  transform: number[],
  itemWidth: number,
  itemHeight: number,
  totalChars: number,
  startChar: number,
  endChar: number
): [number, number, number, number] | null {
  if (!Array.isArray(transform) || transform.length < 6 || totalChars <= 0) return null;
  const [a, b, c, d, e, f] = transform;
  const startFrac = Math.max(0, Math.min(1, startChar / totalChars));
  const endFrac = Math.max(startFrac, Math.min(1, endChar / totalChars));
  if (endFrac - startFrac <= 0) return null;

  const dirLen = Math.hypot(a, b);
  const upLen = Math.hypot(c, d);
  const dx = dirLen > 0 ? a / dirLen : 1;
  const dy = dirLen > 0 ? b / dirLen : 0;
  const ux = upLen > 0 ? c / upLen : 0;
  const uy = upLen > 0 ? d / upLen : 1;

  const w = itemWidth > 0 ? itemWidth : Math.max(10, totalChars * Math.max(4, upLen * 0.52));
  const h = itemHeight > 0 ? itemHeight : Math.max(8, upLen || dirLen || 10);

  const p1x = e + dx * (w * startFrac);
  const p1y = f + dy * (w * startFrac);
  const p2x = e + dx * (w * endFrac) + ux * h;
  const p2y = f + dy * (w * endFrac) + uy * h;

  // Small vertical pad below baseline for descenders
  const padX = ux * (h * 0.22);
  const padY = uy * (h * 0.22);

  return [
    Math.min(p1x - padX, p2x),
    Math.min(p1y - padY, p2y),
    Math.max(p1x - padX, p2x),
    Math.max(p1y - padY, p2y),
  ];
}
