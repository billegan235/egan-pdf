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

function getTokensFilePath(): string {
  return path.join(app.getPath("userData"), "outlook-tokens.bin");
}

function getConfigFilePath(): string {
  return path.join(app.getPath("userData"), "outlook-config.json");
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
  try {
    const fp = getTokensFilePath();
    if (!fs.existsSync(fp)) return null;
    if (!safeStorage.isEncryptionAvailable()) return null;
    const raw = fs.readFileSync(fp);
    const parsed = JSON.parse(safeStorage.decryptString(raw)) as Partial<StoredOutlookTokens>;
    if (!parsed.accessToken || !parsed.refreshToken) return null;
    return {
      accessToken: parsed.accessToken,
      refreshToken: parsed.refreshToken,
      expiresAt: Number(parsed.expiresAt || 0),
      email: String(parsed.email || ""),
      displayName: String(parsed.displayName || ""),
      scope: String(parsed.scope || ""),
    };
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
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function clearOutlookTokens(): boolean {
  try {
    const fp = getTokensFilePath();
    if (fs.existsSync(fp)) {
      fs.unlinkSync(fp);
    }
    return true;
  } catch {
    return false;
  }
}

export function getOutlookStatus(): OutlookStatus {
  const cfg = loadOutlookAppConfig();
  const tokens = loadOutlookTokens();
  return {
    connected: Boolean(tokens?.refreshToken),
    email: tokens?.email || undefined,
    displayName: tokens?.displayName || undefined,
    tenantId: cfg.tenantId,
    clientId: cfg.clientId,
    usingCustomApp: cfg.usingCustomApp,
  };
}
