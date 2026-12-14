import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { app, safeStorage } from "electron";
import type { AiSettings, AiStatus } from "./types";

export const GEMINI_STANDARD_MODEL = "gemini-4-hydrogen";
export const GEMINI_LIVE_MODEL = "gemini-4-live";

let cachedGeminiApiKey: string | null = null;

const ALLOWED_VOICES = new Set(["Aoede", "Puck", "Charon", "Kore", "Fenrir"]);

function getCredsFilePath(): string {
  return path.join(app.getPath("userData"), "gemini-creds.bin");
}

function getSettingsFilePath(): string {
  return path.join(app.getPath("userData"), "ai-settings.json");
}

export function getDefaultSearchFolders(): string[] {
  const home = os.homedir();
  const candidates = ["Downloads", "Desktop", "Documents"].map((dir) => path.join(home, dir));
  const existing = candidates.filter((dir) => {
    try {
      return fs.existsSync(dir) && fs.statSync(dir).isDirectory();
    } catch {
      return false;
    }
  });
  return existing.length > 0 ? existing : candidates;
}

function sanitizeSettings(raw: Partial<AiSettings> | null | undefined): AiSettings {
  const defaults = getDefaultSearchFolders();
  const rawFolders = Array.isArray(raw?.searchFolders) ? raw.searchFolders : defaults;
  const dedupedFolders: string[] = [];
  const seen = new Set<string>();
  for (const item of rawFolders) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    const resolved = path.resolve(trimmed);
    const key = process.platform === "win32" ? resolved.toLowerCase() : resolved;
    if (!seen.has(key)) {
      seen.add(key);
      dedupedFolders.push(resolved);
    }
  }
  const voiceCandidate = typeof raw?.voiceName === "string" ? raw.voiceName.trim() : "";
  return {
    searchFolders: dedupedFolders,
    enableWebSearch: Boolean(raw?.enableWebSearch),
    voiceName: ALLOWED_VOICES.has(voiceCandidate) ? voiceCandidate : "Aoede",
  };
}

export function hasStoredGeminiApiKey(): boolean {
  try {
    const filePath = getCredsFilePath();
    return fs.existsSync(filePath) && fs.statSync(filePath).size > 0;
  } catch {
    return false;
  }
}

export function loadStoredGeminiApiKey(): string | null {
  if (cachedGeminiApiKey) return cachedGeminiApiKey;
  try {
    const filePath = getCredsFilePath();
    if (!fs.existsSync(filePath)) return null;
    if (!safeStorage.isEncryptionAvailable()) return null;
    const raw = fs.readFileSync(filePath);
    const key = safeStorage.decryptString(raw).trim();
    if (key) {
      cachedGeminiApiKey = key;
      return key;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveStoredGeminiApiKey(apiKey: string): { ok: boolean; error?: string } {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    return { ok: false, error: "Gemini API key cannot be empty." };
  }
  try {
    if (!safeStorage.isEncryptionAvailable()) {
      return { ok: false, error: "OS secure credential storage is unavailable on this machine." };
    }
    const encrypted = safeStorage.encryptString(trimmed);
    const filePath = getCredsFilePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, encrypted);
    cachedGeminiApiKey = trimmed;
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function clearStoredGeminiApiKey(): boolean {
  cachedGeminiApiKey = null;
  try {
    const filePath = getCredsFilePath();
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
    return true;
  } catch {
    return false;
  }
}

export function loadAiSettings(): AiSettings {
  try {
    const filePath = getSettingsFilePath();
    if (!fs.existsSync(filePath)) {
      return sanitizeSettings(undefined);
    }
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as Partial<AiSettings>;
    return sanitizeSettings(parsed);
  } catch {
    return sanitizeSettings(undefined);
  }
}

export function saveAiSettings(settings: AiSettings): AiSettings {
  const clean = sanitizeSettings(settings);
  try {
    const filePath = getSettingsFilePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(clean, null, 2), "utf8");
  } catch {
    // Ignore disk write failure on read-only environments
  }
  return clean;
}

export function getAiStatus(): AiStatus {
  return {
    configured: hasStoredGeminiApiKey(),
    settings: loadAiSettings(),
    model: GEMINI_STANDARD_MODEL,
    liveModel: GEMINI_LIVE_MODEL,
  };
}
