export interface PdfSafetySettings {
  verificationEnabled: boolean;
  quarantineHighRisk: boolean;
  trustedEmails: string[];
  trustedDomains: string[];
}

export interface TrustedSenderMatch {
  trusted: boolean;
  matchType?: "email" | "domain";
  ruleLabel?: string;
}

export const SAFETY_SETTINGS_STORAGE_KEY = "egan_pdf_safety_settings_v1";

export const DEFAULT_SAFETY_SETTINGS: PdfSafetySettings = {
  verificationEnabled: true,
  quarantineHighRisk: true,
  trustedEmails: [],
  trustedDomains: [],
};

const BASIC_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BASIC_DOMAIN_RE = /^[a-z0-9.-]+\.[a-z]{2,}$/;

export function normalizeTrustedEmail(raw: string): string | null {
  const cleaned = raw.trim().toLowerCase().replace(/^mailto:/, "");
  if (!cleaned || !BASIC_EMAIL_RE.test(cleaned)) return null;
  return cleaned;
}

export function normalizeTrustedDomain(raw: string): string | null {
  let cleaned = raw.trim().toLowerCase();
  if (!cleaned) return null;
  if (cleaned.startsWith("@")) cleaned = cleaned.slice(1);
  cleaned = cleaned.replace(/^https?:\/\//, "").split(/[/?#]/)[0] || "";
  cleaned = cleaned.replace(/\.+$/, "");
  if (!cleaned || !cleaned.includes(".") || !BASIC_DOMAIN_RE.test(cleaned)) return null;
  return cleaned;
}

export function extractEmailDomain(email?: string): string | null {
  const normalized = email ? normalizeTrustedEmail(email) : null;
  if (!normalized) return null;
  const atIdx = normalized.lastIndexOf("@");
  if (atIdx < 0) return null;
  return normalizeTrustedDomain(normalized.slice(atIdx + 1));
}

export function matchTrustedSender(
  settings: PdfSafetySettings,
  senderEmail?: string
): TrustedSenderMatch {
  const normalizedEmail = senderEmail ? normalizeTrustedEmail(senderEmail) : null;
  if (!normalizedEmail) return { trusted: false };

  if (settings.trustedEmails.includes(normalizedEmail)) {
    return {
      trusted: true,
      matchType: "email",
      ruleLabel: normalizedEmail,
    };
  }

  const domain = extractEmailDomain(normalizedEmail);
  if (domain) {
    for (const rule of settings.trustedDomains) {
      if (domain === rule || domain.endsWith(`.${rule}`)) {
        return {
          trusted: true,
          matchType: "domain",
          ruleLabel: `@${rule}`,
        };
      }
    }
  }

  return { trusted: false };
}

export function addTrustedEntry(
  settings: PdfSafetySettings,
  rawInput: string
): {
  settings: PdfSafetySettings;
  added?: string;
  kind?: "email" | "domain";
  error?: string;
} {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { settings, error: "Enter an email address or domain (e.g. @titlecompany.com)." };
  }

  if (trimmed.includes("@") && !trimmed.startsWith("@")) {
    const email = normalizeTrustedEmail(trimmed);
    if (!email) {
      return { settings, error: "Enter a valid email address (e.g. processor@lender.com)." };
    }
    if (settings.trustedEmails.includes(email)) {
      return { settings, added: email, kind: "email" };
    }
    return {
      settings: {
        ...settings,
        trustedEmails: [...settings.trustedEmails, email],
      },
      added: email,
      kind: "email",
    };
  }

  const domain = normalizeTrustedDomain(trimmed);
  if (!domain) {
    return { settings, error: "Enter a valid domain (e.g. titlecompany.com or @lender.com)." };
  }
  if (settings.trustedDomains.includes(domain)) {
    return { settings, added: `@${domain}`, kind: "domain" };
  }
  return {
    settings: {
      ...settings,
      trustedDomains: [...settings.trustedDomains, domain],
    },
    added: `@${domain}`,
    kind: "domain",
  };
}

export function removeTrustedEmail(
  settings: PdfSafetySettings,
  email: string
): PdfSafetySettings {
  const target = email.trim().toLowerCase();
  return {
    ...settings,
    trustedEmails: settings.trustedEmails.filter((e) => e !== target),
  };
}

export function removeTrustedDomain(
  settings: PdfSafetySettings,
  domain: string
): PdfSafetySettings {
  const target = normalizeTrustedDomain(domain) || domain.trim().toLowerCase();
  return {
    ...settings,
    trustedDomains: settings.trustedDomains.filter((d) => d !== target),
  };
}

function getDefaultStorage(): Storage | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore storage access errors in restricted environments
  }
  return null;
}

export function loadSafetySettings(
  storage: Pick<Storage, "getItem"> | null = getDefaultStorage(),
  storageKey = SAFETY_SETTINGS_STORAGE_KEY
): PdfSafetySettings {
  if (!storage) return { ...DEFAULT_SAFETY_SETTINGS };
  try {
    const raw = storage.getItem(storageKey);
    if (!raw) return { ...DEFAULT_SAFETY_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<PdfSafetySettings>;
    const trustedEmails = Array.isArray(parsed.trustedEmails)
      ? Array.from(
          new Set(
            parsed.trustedEmails
              .map((v) => (typeof v === "string" ? normalizeTrustedEmail(v) : null))
              .filter((v): v is string => Boolean(v))
          )
        )
      : [];
    const trustedDomains = Array.isArray(parsed.trustedDomains)
      ? Array.from(
          new Set(
            parsed.trustedDomains
              .map((v) => (typeof v === "string" ? normalizeTrustedDomain(v) : null))
              .filter((v): v is string => Boolean(v))
          )
        )
      : [];
    return {
      verificationEnabled:
        typeof parsed.verificationEnabled === "boolean"
          ? parsed.verificationEnabled
          : DEFAULT_SAFETY_SETTINGS.verificationEnabled,
      quarantineHighRisk:
        typeof parsed.quarantineHighRisk === "boolean"
          ? parsed.quarantineHighRisk
          : DEFAULT_SAFETY_SETTINGS.quarantineHighRisk,
      trustedEmails,
      trustedDomains,
    };
  } catch {
    return { ...DEFAULT_SAFETY_SETTINGS };
  }
}

export function saveSafetySettings(
  settings: PdfSafetySettings,
  storage: Pick<Storage, "setItem"> | null = getDefaultStorage(),
  storageKey = SAFETY_SETTINGS_STORAGE_KEY
): void {
  if (!storage) return;
  try {
    storage.setItem(storageKey, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}
