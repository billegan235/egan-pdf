import fs from "node:fs";
import path from "node:path";
import { app, safeStorage } from "electron";
import type { EncompassCredentials } from "./types";

export interface EncompassPublicMeta {
  instanceId?: string;
  username?: string;
  hasPassword: boolean;
}

let cachedEncompassCreds: EncompassCredentials | null = null;

function getCredsFilePath(): string {
  return path.join(app.getPath("userData"), "encompass-creds.bin");
}

function getMetaFilePath(): string {
  return path.join(app.getPath("userData"), "encompass-meta.json");
}

export function hasStoredEncompassCredentials(): boolean {
  try {
    const filePath = getCredsFilePath();
    return fs.existsSync(filePath) && fs.statSync(filePath).size > 0;
  } catch {
    return false;
  }
}

function writeEncompassPublicMeta(creds: EncompassCredentials): void {
  try {
    const meta: EncompassPublicMeta = {
      ...(creds.instanceId ? { instanceId: creds.instanceId } : {}),
      ...(creds.username ? { username: creds.username } : {}),
      hasPassword: Boolean(creds.password),
    };
    const metaPath = getMetaFilePath();
    fs.mkdirSync(path.dirname(metaPath), { recursive: true });
    fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2), "utf8");
  } catch {
    // Ignore metadata write failure
  }
}

export function loadEncompassPublicMeta(): {
  configured: boolean;
  instanceId?: string;
  username?: string;
  hasPassword: boolean;
} {
  if (!hasStoredEncompassCredentials()) {
    return { configured: false, hasPassword: false };
  }
  try {
    const metaPath = getMetaFilePath();
    if (fs.existsSync(metaPath)) {
      const meta = JSON.parse(fs.readFileSync(metaPath, "utf8")) as Partial<EncompassPublicMeta>;
      return {
        configured: true,
        instanceId: typeof meta.instanceId === "string" ? meta.instanceId : undefined,
        username: typeof meta.username === "string" ? meta.username : undefined,
        hasPassword: Boolean(meta.hasPassword),
      };
    }
  } catch {
    // Ignore corrupt public metadata
  }
  return { configured: true, hasPassword: false };
}

export function loadStoredEncompassCredentials(): EncompassCredentials | null {
  if (cachedEncompassCreds) return cachedEncompassCreds;
  try {
    const filePath = getCredsFilePath();
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath);
    if (!safeStorage.isEncryptionAvailable()) {
      return null;
    }
    const json = safeStorage.decryptString(raw);
    const parsed = JSON.parse(json) as EncompassCredentials;
    if (!fs.existsSync(getMetaFilePath())) {
      writeEncompassPublicMeta(parsed);
    }
    cachedEncompassCreds = parsed;
    return parsed;
  } catch {
    return null;
  }
}

export function saveStoredEncompassCredentials(creds: EncompassCredentials): { ok: boolean; error?: string } {
  try {
    if (!safeStorage.isEncryptionAvailable()) {
      return { ok: false, error: "OS secure credential storage is unavailable on this machine." };
    }
    const encrypted = safeStorage.encryptString(JSON.stringify(creds));
    const filePath = getCredsFilePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, encrypted);
    writeEncompassPublicMeta(creds);
    cachedEncompassCreds = creds;
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function clearStoredEncompassCredentials(): boolean {
  cachedEncompassCreds = null;
  try {
    const filePath = getCredsFilePath();
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
    const metaPath = getMetaFilePath();
    if (fs.existsSync(metaPath)) {
      fs.unlinkSync(metaPath);
    }
    return true;
  } catch {
    return false;
  }
}
