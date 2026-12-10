import type { RecentFileEntry } from "./types";

export const MAX_RECENT_FILES = 20;

export function basenameOf(filePath: string): string {
  const parts = filePath.trim().split(/[\\/]/).filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : filePath.trim();
}

function normalizePathKey(filePath: string, caseInsensitive: boolean): string {
  const trimmed = filePath.trim();
  return caseInsensitive ? trimmed.toLowerCase() : trimmed;
}

/**
 * Adds or moves a file to the top of the recent files list, deduplicating by path
 * and capping the list at `max` entries (default 20).
 */
export function upsertRecentFile(
  list: RecentFileEntry[],
  filePath: string,
  name?: string,
  now = Date.now(),
  max = MAX_RECENT_FILES,
  caseInsensitive = false
): RecentFileEntry[] {
  const trimmed = filePath.trim();
  if (!trimmed || max <= 0) return list.slice(0, Math.max(0, max));

  const targetKey = normalizePathKey(trimmed, caseInsensitive);
  const resolvedName = name?.trim() || basenameOf(trimmed);
  const nextEntry: RecentFileEntry = {
    path: trimmed,
    name: resolvedName,
    openedAt: Number.isFinite(now) ? now : Date.now(),
  };

  const filtered = list.filter(
    (entry) => normalizePathKey(entry.path, caseInsensitive) !== targetKey
  );
  return [nextEntry, ...filtered].slice(0, max);
}

/**
 * Removes any entry matching `filePath` from the recent files list.
 */
export function removeRecentFile(
  list: RecentFileEntry[],
  filePath: string,
  caseInsensitive = false
): RecentFileEntry[] {
  const trimmed = filePath.trim();
  if (!trimmed) return list;
  const targetKey = normalizePathKey(trimmed, caseInsensitive);
  return list.filter(
    (entry) => normalizePathKey(entry.path, caseInsensitive) !== targetKey
  );
}

/**
 * Validates and normalizes persisted recent-files JSON, keeping newest unique entries
 * up to `max`.
 */
export function sanitizeRecentFiles(
  raw: unknown,
  max = MAX_RECENT_FILES,
  caseInsensitive = false
): RecentFileEntry[] {
  if (!Array.isArray(raw) || max <= 0) return [];
  const seen = new Set<string>();
  const cleaned: RecentFileEntry[] = [];

  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rawPath = (item as { path?: unknown }).path;
    if (typeof rawPath !== "string") continue;
    const trimmedPath = rawPath.trim();
    if (!trimmedPath) continue;

    const key = normalizePathKey(trimmedPath, caseInsensitive);
    if (seen.has(key)) continue;
    seen.add(key);

    const rawName = (item as { name?: unknown }).name;
    const rawOpenedAt = (item as { openedAt?: unknown }).openedAt;
    cleaned.push({
      path: trimmedPath,
      name: typeof rawName === "string" && rawName.trim() ? rawName.trim() : basenameOf(trimmedPath),
      openedAt: typeof rawOpenedAt === "number" && Number.isFinite(rawOpenedAt) ? rawOpenedAt : 0,
    });
    if (cleaned.length >= max) break;
  }

  return cleaned;
}

/**
 * Formats a compact folder path for menus and dropdown subtitles, shortening home
 * directories to `~` and truncating very deep paths to the last two segments.
 */
export function formatRecentFolder(filePath: string): string {
  const trimmed = filePath.trim();
  if (!trimmed) return "";

  const isWin = /^[a-zA-Z]:[\\/]/.test(trimmed) || trimmed.startsWith("\\\\");
  const sep = isWin ? "\\" : "/";
  const parts = trimmed.split(/[\\/]/);
  if (parts.length <= 1) return "";

  const dirParts = parts.slice(0, -1);
  let dir = dirParts.join(sep);

  if (!isWin) {
    dir = dir.replace(/^\/Users\/[^/]+/, "~").replace(/^\/home\/[^/]+/, "~");
  } else {
    dir = dir.replace(/^[a-zA-Z]:\\Users\\[^\\]+/i, "~");
  }

  if (dir.length > 44) {
    const tail = dirParts.filter(Boolean).slice(-2).join(sep);
    return tail ? `…${sep}${tail}` : dir;
  }
  return dir || sep;
}

/**
 * Formats a timestamp as a concise relative time string (`Just now`, `5m ago`, `2h ago`, `Dec 8`).
 */
export function formatRelativeTime(openedAt: number, now = Date.now()): string {
  if (!Number.isFinite(openedAt) || openedAt <= 0) return "";
  const diffMs = Math.max(0, now - openedAt);
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(openedAt).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}
