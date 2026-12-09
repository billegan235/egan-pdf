import fs from "node:fs";
import path from "node:path";
import { app, safeStorage } from "electron";
import type { EncompassCredentials } from "./types";

function getCredsFilePath(): string {
  return path.join(app.getPath("userData"), "encompass-creds.bin");
}

export function loadStoredEncompassCredentials(): EncompassCredentials | null {
  try {
    const filePath = getCredsFilePath();
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath);
    if (!safeStorage.isEncryptionAvailable()) {
      return null;
    }
    const json = safeStorage.decryptString(raw);
    return JSON.parse(json) as EncompassCredentials;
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
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function clearStoredEncompassCredentials(): boolean {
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
