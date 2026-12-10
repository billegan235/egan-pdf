import path from "node:path";

export interface LocalCandidateFile {
  path: string;
  name: string;
  folder: string;
  sizeBytes: number;
  modifiedAt: number;
  snippet?: string;
}

const INDEXABLE_EXTENSIONS = new Set([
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
]);

const SKIPPED_DIRS = new Set([
  "node_modules",
  ".git",
  ".Trash",
  "Library",
  "AppData",
  "$RECYCLE.BIN",
  "System Volume Information",
]);

export function isPathWithinApprovedFolders(
  targetPath: string,
  approvedFolders: string[],
  isWin = process.platform === "win32"
): boolean {
  if (!targetPath || approvedFolders.length === 0) return false;
  const resolvedTarget = path.resolve(targetPath);
  const normTarget = isWin ? resolvedTarget.toLowerCase() : resolvedTarget;

  for (const folder of approvedFolders) {
    if (!folder || !folder.trim()) continue;
    const resolvedFolder = path.resolve(folder);
    const normFolder = isWin ? resolvedFolder.toLowerCase() : resolvedFolder;
    if (normTarget === normFolder) return true;
    const prefix = normFolder.endsWith(path.sep) ? normFolder : normFolder + path.sep;
    if (normTarget.startsWith(prefix)) return true;
  }
  return false;
}

export function isSkippedDirectoryName(dirName: string): boolean {
  if (!dirName || dirName.startsWith(".")) return true;
  return SKIPPED_DIRS.has(dirName);
}

export function isIndexableCandidateFile(filePath: string): boolean {
  const base = path.basename(filePath);
  if (!base || base.startsWith(".")) return false;
  const ext = path.extname(base).toLowerCase();
  return INDEXABLE_EXTENSIONS.has(ext);
}

export function preRankLocalCandidates(
  candidates: LocalCandidateFile[],
  query: string,
  maxCount = 35
): LocalCandidateFile[] {
  const tokens = query
    .toLowerCase()
    .split(/[^a-z0-9]+/i)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);

  const now = Date.now();
  const scored = candidates.map((item) => {
    const haystack = `${item.name} ${item.folder} ${item.snippet ?? ""}`.toLowerCase();
    let score = 0;
    for (const token of tokens) {
      if (item.name.toLowerCase().includes(token)) {
        score += 12;
      } else if (item.folder.toLowerCase().includes(token)) {
        score += 6;
      } else if (haystack.includes(token)) {
        score += 4;
      }
    }
    // Small recency tie-breaker (recent 30 days)
    const ageDays = Math.max(0, (now - item.modifiedAt) / (1000 * 60 * 60 * 24));
    const recencyBonus = Math.max(0, 3 - ageDays * 0.1);
    return { item, score: score + recencyBonus };
  });

  scored.sort((a, b) => b.score - a.score || b.item.modifiedAt - a.item.modifiedAt);
  return scored.slice(0, maxCount).map((entry) => entry.item);
}
