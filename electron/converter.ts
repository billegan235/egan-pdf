import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { BrowserWindow, nativeImage } from "electron";
import {
  classifyFileExtension,
  convertDocxBufferToHtml,
  convertRtfFallbackToHtml,
  convertTxtBufferToHtml,
  SUPPORTED_EXTENSIONS,
  wrapHtmlForPdfPrint,
} from "./converterLogic";
import type { PageSourceFileResult } from "./types";

function runExecFile(
  file: string,
  args: string[],
  maxBuffer = 32 * 1024 * 1024
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { maxBuffer }, (err, stdout, stderr) => {
      if (err) {
        reject(new Error(stderr?.trim() || err.message));
      } else {
        resolve({ stdout, stderr });
      }
    });
  });
}

function lockConverterWindowNetwork(win: BrowserWindow, allowedDir: string): void {
  const allowedDirUrl = pathToFileURL(path.resolve(allowedDir) + path.sep).href;
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith(allowedDirUrl)) {
      event.preventDefault();
    }
  });
  win.webContents.session.webRequest.onBeforeRequest((details, callback) => {
    const reqUrl = details.url || "";
    const allowed = reqUrl.startsWith(allowedDirUrl) || reqUrl.startsWith("data:image/");
    callback({ cancel: !allowed });
  });
}

export async function htmlToPdfBytes(html: string): Promise<Uint8Array> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "eganpdf-html-"));
  const htmlPath = path.join(tmpDir, "doc.html");
  let win: BrowserWindow | null = null;
  try {
    const cspMeta =
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data: file:;" />';
    const safeHtml = /<head>/i.test(html)
      ? html.replace(/<head>/i, `<head>${cspMeta}`)
      : `${cspMeta}${html}`;
    fs.writeFileSync(htmlPath, safeHtml, "utf8");
    win = new BrowserWindow({
      show: false,
      width: 816,
      height: 1056,
      webPreferences: {
        javascript: false,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false,
        partition: `converter-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      },
    });
    lockConverterWindowNetwork(win, tmpDir);
    await win.loadFile(htmlPath);
    const pdfBuf = await win.webContents.printToPDF({
      pageSize: "Letter",
      printBackground: true,
      margins: { marginType: "default" },
    });
    return new Uint8Array(pdfBuf);
  } finally {
    if (win && !win.isDestroyed()) {
      win.destroy();
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function imageFileUrlToPdfBytes(inputBytes: Uint8Array, ext: string): Promise<Uint8Array> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "eganpdf-imgpdf-"));
  const safeExt = ext.replace(/[^a-z0-9]/gi, "") || "img";
  const imgPath = path.join(tmpDir, `photo.${safeExt}`);
  const htmlPath = path.join(tmpDir, "photo.html");
  let win: BrowserWindow | null = null;
  try {
    fs.writeFileSync(imgPath, Buffer.from(inputBytes));
    const html = `<!doctype html>
<html>
<head><meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src file: data:;" />
<style>
  @page { size: letter; margin: 0.35in; }
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; background: #fff; }
  img { max-width: 100%; max-height: 100%; object-fit: contain; }
</style>
</head>
<body><img src="./photo.${safeExt}" /></body>
</html>`;
    fs.writeFileSync(htmlPath, html, "utf8");
    win = new BrowserWindow({
      show: false,
      width: 816,
      height: 1056,
      webPreferences: {
        javascript: false,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false,
        partition: `converter-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      },
    });
    lockConverterWindowNetwork(win, tmpDir);
    await win.loadFile(htmlPath);
    const pdfBuf = await win.webContents.printToPDF({
      pageSize: "Letter",
      printBackground: true,
      margins: { marginType: "none" },
    });
    return new Uint8Array(pdfBuf);
  } finally {
    if (win && !win.isDestroyed()) {
      win.destroy();
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function convertWithSipsToJpeg(inputBytes: Uint8Array, ext: string): Promise<Uint8Array> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "eganpdf-sips-"));
  const safeExt = ext.replace(/[^a-z0-9]/gi, "") || "bin";
  const inPath = path.join(tmpDir, `in.${safeExt}`);
  const outPath = path.join(tmpDir, "out.jpg");
  try {
    fs.writeFileSync(inPath, Buffer.from(inputBytes));
    await runExecFile("/usr/bin/sips", [
      "-s",
      "format",
      "jpeg",
      "-s",
      "formatOptions",
      "90",
      inPath,
      "--out",
      outPath,
    ]);
    const outBuf = fs.readFileSync(outPath);
    return new Uint8Array(outBuf);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function convertLegacyDocOrRtfWithTextutil(inputBytes: Uint8Array, ext: string): Promise<string> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "eganpdf-textutil-"));
  const safeExt = ext.replace(/[^a-z0-9]/gi, "") || "doc";
  const inPath = path.join(tmpDir, `doc.${safeExt}`);
  try {
    fs.writeFileSync(inPath, Buffer.from(inputBytes));
    const { stdout } = await runExecFile("/usr/bin/textutil", [
      "-convert",
      "html",
      "-stdout",
      inPath,
    ]);
    return stdout || wrapHtmlForPdfPrint("<p></p>");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function tryLibreOfficeDocToPdf(inputBytes: Uint8Array, ext: string): Promise<Uint8Array | null> {
  const candidates = [
    "soffice",
    "C:\\Program Files\\LibreOffice\\program\\soffice.exe",
    "C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe",
  ];
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "eganpdf-soffice-"));
  const safeExt = ext.replace(/[^a-z0-9]/gi, "") || "doc";
  const inPath = path.join(tmpDir, `input.${safeExt}`);
  const outPath = path.join(tmpDir, "input.pdf");
  try {
    fs.writeFileSync(inPath, Buffer.from(inputBytes));
    for (const bin of candidates) {
      try {
        await runExecFile(bin, ["--headless", "--convert-to", "pdf", "--outdir", tmpDir, inPath]);
        if (fs.existsSync(outPath)) {
          return new Uint8Array(fs.readFileSync(outPath));
        }
      } catch {
        // Try next candidate
      }
    }
    return null;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function convertHeicFallbackToJpeg(inputBytes: Uint8Array): Promise<Uint8Array> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const heicConvert = require("heic-convert") as (opts: {
    buffer: Buffer;
    format: "JPEG" | "PNG";
    quality?: number;
  }) => Promise<ArrayBuffer | Uint8Array | Buffer>;
  const out = await heicConvert({
    buffer: Buffer.from(inputBytes),
    format: "JPEG",
    quality: 0.9,
  });
  return new Uint8Array(out);
}

export async function convertFileToSource(input: {
  name: string;
  bytes: Uint8Array;
  filePath?: string;
}): Promise<PageSourceFileResult> {
  const kind = classifyFileExtension(input.name);
  const ext = path.extname(input.name).toLowerCase().replace(/^\./, "");
  const stem = path.basename(input.name, path.extname(input.name)) || "document";
  const filePath = input.filePath ?? "";

  if (kind === "pdf") {
    return {
      name: input.name,
      path: filePath,
      kind: "pdf",
      mimeType: "application/pdf",
      bytes: input.bytes,
    };
  }

  if (kind === "docx") {
    const html = await convertDocxBufferToHtml(Buffer.from(input.bytes), stem);
    const pdfBytes = await htmlToPdfBytes(html);
    return {
      name: `${stem}.pdf`,
      path: "",
      kind: "pdf",
      mimeType: "application/pdf",
      bytes: pdfBytes,
    };
  }

  if (kind === "doc") {
    if (process.platform === "darwin") {
      const html = await convertLegacyDocOrRtfWithTextutil(input.bytes, ext);
      const pdfBytes = await htmlToPdfBytes(html);
      return {
        name: `${stem}.pdf`,
        path: "",
        kind: "pdf",
        mimeType: "application/pdf",
        bytes: pdfBytes,
      };
    }
    const sofficePdf = await tryLibreOfficeDocToPdf(input.bytes, ext);
    if (sofficePdf) {
      return {
        name: `${stem}.pdf`,
        path: "",
        kind: "pdf",
        mimeType: "application/pdf",
        bytes: sofficePdf,
      };
    }
    throw new Error(
      "Legacy .doc files require saving as .docx (which converts natively on Windows) or opening on Mac."
    );
  }

  if (kind === "rtf") {
    const html =
      process.platform === "darwin"
        ? await convertLegacyDocOrRtfWithTextutil(input.bytes, ext)
        : convertRtfFallbackToHtml(Buffer.from(input.bytes), stem);
    const pdfBytes = await htmlToPdfBytes(html);
    return {
      name: `${stem}.pdf`,
      path: "",
      kind: "pdf",
      mimeType: "application/pdf",
      bytes: pdfBytes,
    };
  }

  if (kind === "txt") {
    const html = convertTxtBufferToHtml(Buffer.from(input.bytes), stem);
    const pdfBytes = await htmlToPdfBytes(html);
    return {
      name: `${stem}.pdf`,
      path: "",
      kind: "pdf",
      mimeType: "application/pdf",
      bytes: pdfBytes,
    };
  }

  if (kind === "heic") {
    const jpegBytes =
      process.platform === "darwin"
        ? await convertWithSipsToJpeg(input.bytes, ext)
        : await convertHeicFallbackToJpeg(input.bytes);
    return {
      name: `${stem}.jpg`,
      path: "",
      kind: "image",
      mimeType: "image/jpeg",
      bytes: jpegBytes,
    };
  }

  if (kind === "image-direct") {
    return {
      name: input.name,
      path: filePath,
      kind: "image",
      mimeType: ext === "png" ? "image/png" : "image/jpeg",
      bytes: input.bytes,
    };
  }

  if (kind === "image-convert") {
    if (process.platform === "darwin") {
      const jpegBytes = await convertWithSipsToJpeg(input.bytes, ext);
      return {
        name: `${stem}.jpg`,
        path: "",
        kind: "image",
        mimeType: "image/jpeg",
        bytes: jpegBytes,
      };
    }
    const img = nativeImage.createFromBuffer(Buffer.from(input.bytes));
    if (!img.isEmpty()) {
      const jpegBuf = img.toJPEG(90);
      return {
        name: `${stem}.jpg`,
        path: "",
        kind: "image",
        mimeType: "image/jpeg",
        bytes: new Uint8Array(jpegBuf),
      };
    }
    const pdfBytes = await imageFileUrlToPdfBytes(input.bytes, ext);
    return {
      name: `${stem}.pdf`,
      path: "",
      kind: "pdf",
      mimeType: "application/pdf",
      bytes: pdfBytes,
    };
  }

  throw new Error(
    `Unsupported file type ".${ext || "unknown"}". Supported formats: ${SUPPORTED_EXTENSIONS.join(", ")}.`
  );
}
