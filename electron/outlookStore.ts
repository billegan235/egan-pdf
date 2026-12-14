import fs from "node:fs";
import path from "node:path";
import { app, safeStorage } from "electron";
import { DEFAULT_ENTRA_CLIENT_ID, DEFAULT_ENTRA_TENANT_ID } from "./outlookLogic";
import type { OutlookStatus } from "./types";

export interface StoredOutlookTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  email: string;
  displayName: string;
  scope: string;
}

export interface StoredOutlookAppConfig {
  tenantId?: string;
  clientId?: string;
}

let cachedOutlookTokens: StoredOutlookTokens | null = null;

function getTokensFilePath(): string {
  return path.join(app.getPath("userData"), "outlook-tokens.bin");
}

function getConfigFilePath(): string {
  return path.join(app.getPath("userData"), "outlook-config.json");
}

function getMetaFilePath(): string {
  return path.join(app.getPath("userData"), "outlook-meta.json");
}

export function hasStoredOutlookTokens(): boolean {
  try {
    const fp = getTokensFilePath();
    return fs.existsSync(fp) && fs.statSync(fp).size > 0;
  } catch {
    return false;
  }
}

function writeOutlookMeta(meta: { email?: string; displayName?: string }): void {
  try {
    const clean = {
      ...(meta.email ? { email: meta.email } : {}),
      ...(meta.displayName ? { displayName: meta.displayName } : {}),
    };
    const fp = getMetaFilePath();
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    fs.writeFileSync(fp, JSON.stringify(clean, null, 2), "utf8");
  } catch {
    // Ignore metadata write failure
  }
}

function readOutlookMeta(): { email?: string; displayName?: string } | null {
  try {
    const fp = getMetaFilePath();
    if (!fs.existsSync(fp)) return null;
    const parsed = JSON.parse(fs.readFileSync(fp, "utf8")) as {
      email?: unknown;
      displayName?: unknown;
    };
    return {
      email: typeof parsed.email === "string" ? parsed.email : undefined,
      displayName: typeof parsed.displayName === "string" ? parsed.displayName : undefined,
    };
  } catch {
    return null;
  }
}

export function loadOutlookAppConfig(): {
  tenantId: string;
  clientId: string;
  usingCustomApp: boolean;
} {
  try {
    const fp = getConfigFilePath();
    if (fs.existsSync(fp)) {
      const parsed = JSON.parse(fs.readFileSync(fp, "utf8")) as StoredOutlookAppConfig;
      const tenantId = (parsed.tenantId || "").trim() || DEFAULT_ENTRA_TENANT_ID;
      const clientId = (parsed.clientId || "").trim() || DEFAULT_ENTRA_CLIENT_ID;
      const usingCustomApp =
        tenantId !== DEFAULT_ENTRA_TENANT_ID || clientId !== DEFAULT_ENTRA_CLIENT_ID;
      return { tenantId, clientId, usingCustomApp };
    }
  } catch {
    // Fall back to default app IDs
  }
  return {
    tenantId: DEFAULT_ENTRA_TENANT_ID,
    clientId: DEFAULT_ENTRA_CLIENT_ID,
    usingCustomApp: false,
  };
}

export function saveOutlookAppConfig(config: StoredOutlookAppConfig): void {
  const clean: StoredOutlookAppConfig = {
    ...(config.tenantId?.trim() ? { tenantId: config.tenantId.trim() } : {}),
    ...(config.clientId?.trim() ? { clientId: config.clientId.trim() } : {}),
  };
  try {
    const fp = getConfigFilePath();
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    if (!clean.tenantId && !clean.clientId) {
      if (fs.existsSync(fp)) fs.unlinkSync(fp);
    } else {
      fs.writeFileSync(fp, JSON.stringify(clean, null, 2), "utf8");
    }
  } catch {
    // Ignore disk write failure on read-only environments
  }
}

export function loadOutlookTokens(): StoredOutlookTokens | null {
  if (cachedOutlookTokens) return cachedOutlookTokens;
  try {
    const fp = getTokensFilePath();
    if (!fs.existsSync(fp)) return null;
    if (!safeStorage.isEncryptionAvailable()) return null;
    const raw = fs.readFileSync(fp);
    const parsed = JSON.parse(safeStorage.decryptString(raw)) as Partial<StoredOutlookTokens>;
    if (!parsed.accessToken || !parsed.refreshToken) return null;
    const result = {
      accessToken: parsed.accessToken,
      refreshToken: parsed.refreshToken,
      expiresAt: Number(parsed.expiresAt || 0),
      email: String(parsed.email || ""),
      displayName: String(parsed.displayName || ""),
      scope: String(parsed.scope || ""),
    };
    if (!fs.existsSync(getMetaFilePath())) {
      writeOutlookMeta({ email: result.email, displayName: result.displayName });
    }
    cachedOutlookTokens = result;
    return result;
  } catch {
    return null;
  }
}

export function saveOutlookTokens(tokens: StoredOutlookTokens): { ok: boolean; error?: string } {
  try {
    if (!safeStorage.isEncryptionAvailable()) {
      return { ok: false, error: "OS secure credential storage is unavailable on this machine." };
    }
    const encrypted = safeStorage.encryptString(JSON.stringify(tokens));
    const fp = getTokensFilePath();
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    fs.writeFileSync(fp, encrypted);
    writeOutlookMeta({ email: tokens.email, displayName: tokens.displayName });
    cachedOutlookTokens = tokens;
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function clearOutlookTokens(): boolean {
  cachedOutlookTokens = null;
  try {
    const fp = getTokensFilePath();
    if (fs.existsSync(fp)) {
      fs.unlinkSync(fp);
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

export function getOutlookStatus(): OutlookStatus {
  const cfg = loadOutlookAppConfig();
  const connected = hasStoredOutlookTokens();
  const meta = connected ? readOutlookMeta() : null;
  return {
    connected,
    email: meta?.email || undefined,
    displayName: meta?.displayName || undefined,
    tenantId: cfg.tenantId,
    clientId: cfg.clientId,
    usingCustomApp: cfg.usingCustomApp,
  };
}
