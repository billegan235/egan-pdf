export const GEMINI_DECISION_MODEL = "gemini-decision-2";
export const GEMINI_DECISION_FALLBACK_MODEL = "gemini-decision-1";
export const EFOLDER_AUTO_MATCH_THRESHOLD = 0.75;
export const NONE_OPTION_KEY = "__none__";
export const MAX_DECISION_OPTIONS = 80;

export interface EfolderCandidateDoc {
  id: string;
  title: string;
  applicationName?: string;
  status?: string;
  attachmentCount?: number;
  attachments?: unknown[];
}

export interface EfolderChoiceCriteriaResult {
  criteria: Record<string, string>;
  keyToDoc: Map<string, EfolderCandidateDoc>;
}

export interface EfolderChoiceInterpretation {
  matched: boolean;
  documentId?: string;
  documentTitle?: string;
  confidence: number;
}

/**
 * Builds ChoiceQuestion criteria from Encompass eFolder placeholders,
 * prioritizing empty placeholders first and reserving `__none__` as a
 * calibrated fallback option so low-fit PDFs do not force a wrong bucket.
 */
export function buildEfolderChoiceCriteria(
  documents: EfolderCandidateDoc[],
  maxOptions = MAX_DECISION_OPTIONS
): EfolderChoiceCriteriaResult | null {
  if (!Array.isArray(documents) || documents.length === 0 || maxOptions <= 0) {
    return null;
  }

  const valid = documents.filter((d) => d && typeof d.id === "string" && d.id.trim() && typeof d.title === "string" && d.title.trim());
  if (valid.length === 0) return null;

  const sorted = [...valid].sort((a, b) => {
    const aCount = a.attachmentCount ?? a.attachments?.length ?? 0;
    const bCount = b.attachmentCount ?? b.attachments?.length ?? 0;
    if ((aCount === 0) !== (bCount === 0)) return aCount === 0 ? -1 : 1;
    return 0;
  });

  const criteria: Record<string, string> = {};
  const keyToDoc = new Map<string, EfolderCandidateDoc>();
  const cap = Math.min(maxOptions, 250);

  for (const doc of sorted.slice(0, cap)) {
    const key = `doc_${keyToDoc.size}`;
    const count = doc.attachmentCount ?? doc.attachments?.length ?? 0;
    const countLabel = count === 0 ? "Empty" : `${count} file${count === 1 ? "" : "s"}`;
    const meta = [doc.applicationName, doc.status].filter(Boolean).join(" / ");
    const cleanTitle = doc.title.replace(/\s+/g, " ").trim();
    criteria[key] = meta
      ? `${cleanTitle} [${countLabel}] (${meta})`
      : `${cleanTitle} [${countLabel}]`;
    keyToDoc.set(key, doc);
  }

  if (keyToDoc.size === 0) return null;

  criteria[NONE_OPTION_KEY] =
    "The PDF does not clearly match any listed Encompass eFolder placeholder or belongs in Unassigned Files.";

  return { criteria, keyToDoc };
}

/**
 * Maps a Gemini Decisions ChoiceAnswer back to a concrete eFolder placeholder
 * only when the winning option is a valid bucket and confidence meets threshold.
 */
export function interpretEfolderChoiceAnswer(
  answer: unknown,
  keyToDoc: Map<string, EfolderCandidateDoc>,
  threshold = EFOLDER_AUTO_MATCH_THRESHOLD
): EfolderChoiceInterpretation {
  if (!answer || typeof answer !== "object") {
    return { matched: false, confidence: 0 };
  }
  const candidate = answer as {
    type?: unknown;
    choice?: unknown;
    confidence?: unknown;
  };
  if (candidate.type !== "choice" || typeof candidate.choice !== "string") {
    return { matched: false, confidence: 0 };
  }
  const confidence =
    typeof candidate.confidence === "number" && Number.isFinite(candidate.confidence)
      ? Math.max(0, Math.min(1, candidate.confidence))
      : 0;

  if (candidate.choice === NONE_OPTION_KEY) {
    return { matched: false, confidence };
  }
  const doc = keyToDoc.get(candidate.choice);
  if (!doc) {
    return { matched: false, confidence };
  }

  return {
    matched: confidence >= threshold,
    documentId: doc.id,
    documentTitle: doc.title,
    confidence,
  };
}

/**
 * Detects 404 / NOT_FOUND model unavailability errors so callers only fall
 * back from gemini-decision-2 to gemini-decision-1 when the model name is missing.
 */
export function isDecisionModelNotFoundError(err: unknown): boolean {
  const status = (err as { status?: unknown; statusCode?: unknown })?.status ??
    (err as { statusCode?: unknown })?.statusCode;
  if (status === 404) return true;
  const msg =
    err instanceof Error
      ? err.message
      : typeof err === "string"
        ? err
        : JSON.stringify(err ?? "");
  return /\b404\b|NOT_FOUND|not found|is not supported|unknown model/i.test(msg);
}
