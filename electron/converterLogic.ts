import path from "node:path";
import mammoth from "mammoth";

export const SUPPORTED_EXTENSIONS = [
  "pdf",
  "docx",
  "doc",
  "rtf",
  "txt",
  "heic",
  "heif",
  "jpg",
  "jpeg",
  "png",
  "webp",
  "tif",
  "tiff",
  "bmp",
  "gif",
] as const;

export type FileConversionKind =
  | "pdf"
  | "docx"
  | "doc"
  | "rtf"
  | "txt"
  | "heic"
  | "image-direct"
  | "image-convert"
  | "unsupported";

export function classifyFileExtension(filename: string): FileConversionKind {
  const ext = path.extname(filename).toLowerCase().replace(/^\./, "");
  if (ext === "pdf") return "pdf";
  if (ext === "docx") return "docx";
  if (ext === "doc") return "doc";
  if (ext === "rtf") return "rtf";
  if (ext === "txt") return "txt";
  if (ext === "heic" || ext === "heif") return "heic";
  if (ext === "jpg" || ext === "jpeg" || ext === "png") return "image-direct";
  if (ext === "webp" || ext === "tif" || ext === "tiff" || ext === "bmp" || ext === "gif") {
    return "image-convert";
  }
  return "unsupported";
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function wrapHtmlForPdfPrint(innerHtml: string, title = "Document"): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: file:;" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page {
      size: letter;
      margin: 0.7in;
    }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #0f172a;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      font-size: 11pt;
      line-height: 1.48;
    }
    h1, h2, h3, h4 {
      color: #0f172a;
      margin-top: 1.1em;
      margin-bottom: 0.45em;
      page-break-after: avoid;
    }
    p {
      margin: 0 0 0.75em 0;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 0.8em 0;
      font-size: 10pt;
    }
    th, td {
      border: 1px solid #cbd5e1;
      padding: 6px 8px;
      text-align: left;
      vertical-align: top;
    }
    th {
      background: #f1f5f9;
      font-weight: 600;
    }
    img {
      max-width: 100%;
      height: auto;
    }
    pre {
      white-space: pre-wrap;
      word-wrap: break-word;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 10pt;
      line-height: 1.45;
      margin: 0;
    }
    ul, ol {
      margin: 0.4em 0 0.8em 1.4em;
    }
  </style>
</head>
<body>
${innerHtml}
</body>
</html>`;
}

export async function convertDocxBufferToHtml(buffer: Buffer, title?: string): Promise<string> {
  const result = await mammoth.convertToHtml({ buffer });
  return wrapHtmlForPdfPrint(result.value || "<p></p>", title || "Word Document");
}

export function convertTxtBufferToHtml(buffer: Buffer, title?: string): string {
  const text = buffer.toString("utf8");
  return wrapHtmlForPdfPrint(`<pre>${escapeHtml(text)}</pre>`, title || "Text Document");
}

/**
 * Basic RTF-to-plain-text fallback for non-macOS environments where Apple textutil isn't available.
 */
export function convertRtfFallbackToHtml(buffer: Buffer, title?: string): string {
  const raw = buffer.toString("latin1");
  const stripped = raw
    .replace(/\{\\(?:fonttbl|colortbl|stylesheet|info|\*)[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/gi, "")
    .replace(/\\par[d]?/g, "\n")
    .replace(/\\line/g, "\n")
    .replace(/\\tab/g, "\t")
    .replace(/\\'([0-9a-fA-F]{2})/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\[a-zA-Z]+-?\d* ?/g, "")
    .replace(/[{}]/g, "")
    .trim();
  return wrapHtmlForPdfPrint(`<pre>${escapeHtml(stripped)}</pre>`, title || "Rich Text Document");
}
