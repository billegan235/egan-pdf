import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { loadAiSettings, loadStoredGeminiApiKey } from "./aiStore";
import { GEMINI_MODEL } from "./aiTools";
import { loadGenAiModule } from "./genAiLoader";
import {
  isIndexableCandidateFile,
  isPathWithinApprovedFolders,
  isSkippedDirectoryName,
  preRankLocalCandidates,
  type LocalCandidateFile,
} from "./localFileFinderLogic";
import type { AiLocalFileMatch } from "./types";

const MAX_SCAN_DEPTH = 4;
const MAX_SCAN_FILES = 450;
const MAX_SNIPPET_FILE_BYTES = 10 * 1024 * 1024;

function runMdfind(folder: string, query: string): Promise<string[]> {
  if (process.platform !== "darwin") return Promise.resolve([]);
  const tokens = query
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2)
    .slice(0, 4);
  if (tokens.length === 0) return Promise.resolve([]);

  return new Promise((resolve) => {
    execFile(
      "mdfind",
      ["-onlyin", folder, tokens.join(" ")],
      { timeout: 2500, maxBuffer: 2 * 1024 * 1024 },
      (err, stdout) => {
        if (err || !stdout) {
          resolve([]);
          return;
        }
        const paths = stdout
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean)
          .slice(0, 40);
        resolve(paths);
      }
    );
  });
}

function statCandidate(filePath: string): LocalCandidateFile | null {
  try {
    const lstat = fs.lstatSync(filePath);
    if (lstat.isSymbolicLink()) return null;
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return null;
    if (!isIndexableCandidateFile(filePath)) return null;
    return {
      path: filePath,
      name: path.basename(filePath),
      folder: path.dirname(filePath),
      sizeBytes: stat.size,
      modifiedAt: stat.mtimeMs,
    };
  } catch {
    return null;
  }
}

export function isRealPathWithinApprovedFolders(
  targetPath: string,
  approvedFolders: string[]
): boolean {
  try {
    const lstat = fs.lstatSync(targetPath);
    if (lstat.isSymbolicLink()) return false;
    const realTarget = fs.realpathSync(targetPath);
    const realApproved: string[] = [];
    for (const f of approvedFolders) {
      try {
        if (f && fs.existsSync(f)) realApproved.push(fs.realpathSync(f));
      } catch {
        // Skip unresolvable folder
      }
    }
    return isPathWithinApprovedFolders(realTarget, realApproved);
  } catch {
    return false;
  }
}

export async function scanApprovedFolders(
  approvedFolders: string[],
  query = ""
): Promise<LocalCandidateFile[]> {
  const byPath = new Map<string, LocalCandidateFile>();

  const walk = (dir: string, depth: number) => {
    if (byPath.size >= MAX_SCAN_FILES || depth > MAX_SCAN_DEPTH) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (byPath.size >= MAX_SCAN_FILES) break;
      if (entry.isDirectory()) {
        if (!isSkippedDirectoryName(entry.name)) {
          walk(path.join(dir, entry.name), depth + 1);
        }
      } else if (entry.isFile()) {
        const fullPath = path.join(dir, entry.name);
        if (!isIndexableCandidateFile(fullPath)) continue;
        const candidate = statCandidate(fullPath);
        if (candidate) byPath.set(fullPath, candidate);
      }
    }
  };

  for (const folder of approvedFolders) {
    if (!folder || !fs.existsSync(folder)) continue;
    walk(folder, 0);
  }

  // Augment with fast macOS Spotlight index hits (strictly scoped to approvedFolders)
  if (process.platform === "darwin" && query.trim()) {
    const mdfindBatches = await Promise.all(
      approvedFolders
        .filter((f) => fs.existsSync(f))
        .map((folder) => runMdfind(folder, query))
    );
    for (const batch of mdfindBatches) {
      for (const hitPath of batch) {
        if (byPath.has(hitPath)) continue;
        if (!isRealPathWithinApprovedFolders(hitPath, approvedFolders)) continue;
        const candidate = statCandidate(hitPath);
        if (candidate) byPath.set(hitPath, candidate);
      }
    }
  }

  return Array.from(byPath.values()).sort((a, b) => b.modifiedAt - a.modifiedAt);
}

export async function extractLightweightSnippet(filePath: string): Promise<string> {
  try {
    const lstat = fs.lstatSync(filePath);
    if (lstat.isSymbolicLink()) return "";
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size > MAX_SNIPPET_FILE_BYTES) return "";
    const ext = path.extname(filePath).toLowerCase();

    if (ext === ".txt" || ext === ".rtf") {
      const raw = fs.readFileSync(filePath, "utf8").slice(0, 1200);
      return raw.replace(/\s+/g, " ").trim().slice(0, 600);
    }

    if (ext === ".docx") {
      // Dynamic require so Electron main loads mammoth only when inspecting a candidate .docx
      const mammoth = require("mammoth") as {
        extractRawText: (input: { buffer: Buffer }) => Promise<{ value: string }>;
      };
      const buf = fs.readFileSync(filePath);
      const res = await mammoth.extractRawText({ buffer: buf });
      return (res.value || "").replace(/\s+/g, " ").trim().slice(0, 600);
    }

    if (ext === ".pdf") {
      // Read first 64 KB to surface readable metadata/uncompressed text fragments cleanly
      const fd = fs.openSync(filePath, "r");
      try {
        const len = Math.min(64 * 1024, stat.size);
        const buf = Buffer.alloc(len);
        fs.readSync(fd, buf, 0, len, 0);
        const ascii = buf.toString("latin1");
        const titleMatch = ascii.match(/\/Title\s*\(([^)]{2,120})\)/);
        const subjectMatch = ascii.match(/\/Subject\s*\(([^)]{2,120})\)/);
        const parts = [titleMatch?.[1], subjectMatch?.[1]].filter(Boolean);
        return parts.join(" — ").slice(0, 400);
      } finally {
        fs.closeSync(fd);
      }
    }
    return "";
  } catch {
    return "";
  }
}

const LOCAL_FILE_RANK_SCHEMA = {
  type: "object",
  properties: {
    matches: {
      type: "array",
      items: {
        type: "object",
        properties: {
          index: { type: "integer" },
          reason: { type: "string" },
        },
        required: ["index", "reason"],
      },
    },
  },
  required: ["matches"],
};

export async function searchLocalFilesWithAi(
  query: string,
  overrideFolders?: string[],
  overrideApiKey?: string | null
): Promise<{ ok: boolean; matches: AiLocalFileMatch[]; error?: string }> {
  const settings = loadAiSettings();
  const approvedFolders = overrideFolders ?? settings.searchFolders;
  if (approvedFolders.length === 0) {
    return {
      ok: false,
      matches: [],
      error: "No local search folders are configured in AI Settings.",
    };
  }

  const allCandidates = await scanApprovedFolders(approvedFolders, query);
  if (allCandidates.length === 0) {
    return { ok: true, matches: [] };
  }

  const topCandidates = preRankLocalCandidates(allCandidates, query, 28);
  await Promise.all(
    topCandidates.slice(0, 12).map(async (c) => {
      c.snippet = await extractLightweightSnippet(c.path);
    })
  );

  const apiKey = overrideApiKey !== undefined ? overrideApiKey : loadStoredGeminiApiKey();
  if (!apiKey) {
    return {
      ok: true,
      matches: topCandidates.slice(0, 6).map((c) => ({
        path: c.path,
        name: c.name,
        folder: c.folder,
        sizeBytes: c.sizeBytes,
        modifiedAt: c.modifiedAt,
        reason: "Matched filename/folder locally (add Gemini API key for smart semantic matching).",
      })),
    };
  }

  try {
    const { GoogleGenAI } = await loadGenAiModule();
    const ai = new GoogleGenAI({ apiKey });

    const listing = topCandidates
      .map((c, idx) => {
        const modDate = new Date(c.modifiedAt).toISOString().slice(0, 10);
        const kb = Math.max(1, Math.round(c.sizeBytes / 1024));
        const snippetPart = c.snippet ? ` | snippet: ${c.snippet}` : "";
        return `[${idx}] name="${c.name}" | folder="${c.folder}" | modified=${modDate} | size=${kb}KB${snippetPart}`;
      })
      .join("\n");

    const prompt = [
      `User is looking for a document matching: "${query}"`,
      "Pick up to 6 best matching files from the approved read-only folder listing below. Return empty matches if none fit.",
      listing,
    ].join("\n\n");

    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      input: prompt,
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: LOCAL_FILE_RANK_SCHEMA,
      },
    } as never);

    const raw = typeof (interaction as { output_text?: string }).output_text === "string"
      ? (interaction as { output_text: string }).output_text
      : "";
    const parsed = JSON.parse(raw) as {
      matches?: Array<{ index?: number; reason?: string }>;
    };
    const picked: AiLocalFileMatch[] = [];
    const used = new Set<number>();

    for (const m of parsed.matches ?? []) {
      const idx = Number(m.index);
      if (!Number.isInteger(idx) || idx < 0 || idx >= topCandidates.length || used.has(idx)) {
        continue;
      }
      used.add(idx);
      const item = topCandidates[idx];
      if (!isRealPathWithinApprovedFolders(item.path, approvedFolders)) continue;
      picked.push({
        path: item.path,
        name: item.name,
        folder: item.folder,
        sizeBytes: item.sizeBytes,
        modifiedAt: item.modifiedAt,
        reason: String(m.reason || "Matched your description"),
      });
    }

    if (picked.length > 0) {
      return { ok: true, matches: picked };
    }
  } catch {
    // Fall back silently to local pre-ranked list on API hiccup
  }

  return {
    ok: true,
    matches: topCandidates.slice(0, 5).map((c) => ({
      path: c.path,
      name: c.name,
      folder: c.folder,
      sizeBytes: c.sizeBytes,
      modifiedAt: c.modifiedAt,
      reason: "Matched local folder scan",
    })),
  };
}
