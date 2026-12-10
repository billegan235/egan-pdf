export type GenAiModule = typeof import("@google/genai");

let cachedModule: GenAiModule | null = null;

export async function loadGenAiModule(): Promise<GenAiModule> {
  if (cachedModule) return cachedModule;
  const loaded = require("@google/genai") as GenAiModule;
  cachedModule = loaded;
  return loaded;
}

export function formatGeminiError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  if (lower.includes("401") || lower.includes("api_key_invalid") || lower.includes("api key")) {
    return "Your Gemini API key was rejected. Open AI Settings and double-check the key from Google AI Studio.";
  }
  if (lower.includes("403") || lower.includes("permission")) {
    return "This API key does not have permission for Gemini. Make sure the Gemini API is enabled on it.";
  }
  if (lower.includes("429") || lower.includes("quota") || lower.includes("rate")) {
    return "Gemini rate limit or quota reached. Wait a few seconds and try again.";
  }
  if (lower.includes("enotfound") || lower.includes("network") || lower.includes("fetch failed")) {
    return "Could not reach Google Gemini over the internet. Check your connection and try again.";
  }
  return msg;
}
