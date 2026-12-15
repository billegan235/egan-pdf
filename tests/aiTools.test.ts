import { describe, expect, it } from "vitest";
import {
  GEMINI_LIVE_MODEL,
  GEMINI_MODEL,
  buildInteractionsHistoryInput,
  buildInteractionsTools,
  buildLiveFunctionDeclarations,
  buildLiveSystemInstruction,
  extractInteractionResult,
  parseSignatureAuditResponse,
  shouldAttachDocumentBytes,
} from "../electron/aiTools";
import type { AiDocumentContext } from "../electron/types";

const sampleCtx: AiDocumentContext = {
  hasDocument: true,
  documentName: "ClosingPackage.pdf",
  totalPages: 42,
  currentPage: 5,
  selectedPages: [19],
  openTabNames: ["ClosingPackage.pdf"],
};

describe("aiTools", () => {
  it("uses current Gemini 4 / Gemini 4 Live models and conditionally includes google_search", () => {
    expect(GEMINI_MODEL).toBe("gemini-4-hydrogen");
    expect(GEMINI_LIVE_MODEL).toBe("gemini-4-live");

    const withoutWeb = buildInteractionsTools(false);
    expect(withoutWeb.some((t) => t.type === "google_search")).toBe(false);
    expect(withoutWeb.some((t) => t.name === "move_pages")).toBe(true);
    expect(withoutWeb.some((t) => t.name === "search_outlook_emails")).toBe(true);
    expect(withoutWeb.some((t) => t.name === "open_outlook_attachment")).toBe(true);
    expect(withoutWeb.some((t) => t.name === "draft_email")).toBe(true);

    const withWeb = buildInteractionsTools(true);
    expect(withWeb.some((t) => t.type === "google_search")).toBe(true);

    const liveDecls = buildLiveFunctionDeclarations();
    expect(liveDecls.every((d) => d.behavior === "NON_BLOCKING")).toBe(true);
    expect(liveDecls.some((d) => d.name === "read_document")).toBe(true);
    expect(liveDecls.some((d) => d.name === "run_signature_audit")).toBe(true);
    expect(liveDecls.some((d) => d.name === "search_outlook_emails")).toBe(true);
    expect(liveDecls.some((d) => d.name === "draft_email")).toBe(true);

    const liveInstruction = buildLiveSystemInstruction({
      ...sampleCtx,
      documentTextPreview: "[Page 5] Borrower: Jane Doe | Rate: 6.125%",
    });
    expect(liveInstruction).toContain("read_document");
    expect(liveInstruction).toContain("Borrower: Jane Doe | Rate: 6.125%");
  });

  it("extracts text and function calls from interaction.steps schema", () => {
    const interaction = {
      steps: [
        {
          type: "function_call",
          id: "call_1",
          name: "move_pages",
          arguments: { pageNumbers: [19], targetPosition: 32 },
        },
        {
          type: "text",
          text: "Moved Page 19 to Page 32.",
        },
      ],
    };

    const res = extractInteractionResult(interaction);
    expect(res.replyText).toBe("Moved Page 19 to Page 32.");
    expect(res.actions).toEqual([
      {
        id: "call_1",
        name: "move_pages",
        args: { pageNumbers: [19], targetPosition: 32 },
      },
    ]);
  });

  it("parses JSON and fenced JSON signature audit responses and clamps out-of-range page numbers", () => {
    const fenced = [
      "```json",
      JSON.stringify({
        summary: "Found 2 items needing attention.",
        clean: false,
        findings: [
          {
            pageNumber: 999,
            issueType: "missing_initial",
            party: "Co-Borrower",
            detail: "Bottom right initial box blank.",
            confidence: "high",
          },
          {
            pageNumber: 4,
            issueType: "missing_signature",
            party: "Borrower",
            detail: "Signature line blank.",
            confidence: "high",
          },
        ],
      }),
      "```",
    ].join("\n");

    const parsed = parseSignatureAuditResponse(fenced, "SmithClosing.pdf", 40);
    expect(parsed.ok).toBe(true);
    expect(parsed.clean).toBe(false);
    expect(parsed.findings).toHaveLength(2);
    // Sorted by clamped page number ascending
    expect(parsed.findings[0].pageNumber).toBe(4);
    expect(parsed.findings[1].pageNumber).toBe(40);
    expect(parsed.findings[1].issueType).toBe("missing_initial");

    const malformed = parseSignatureAuditResponse("not-json", "SmithClosing.pdf", 12);
    expect(malformed.ok).toBe(false);
    expect(malformed.findings).toEqual([]);
  });

  it("attaches PDF bytes for content questions but skips for pure UI/local file commands", () => {
    expect(shouldAttachDocumentBytes("Move page 19 to 32", sampleCtx)).toBe(false);
    expect(shouldAttachDocumentBytes("Find John Smith paystub", sampleCtx)).toBe(false);
    expect(shouldAttachDocumentBytes("Did I get the Smith addendum in my email?", sampleCtx)).toBe(
      false
    );
    expect(shouldAttachDocumentBytes("Draft an email to Sarah asking her to sign", sampleCtx)).toBe(
      false
    );
    expect(shouldAttachDocumentBytes("Summarize this closing disclosure", sampleCtx)).toBe(true);
    expect(shouldAttachDocumentBytes("Find the closing date", sampleCtx)).toBe(true);
    expect(shouldAttachDocumentBytes("Draft an email summarizing this contract", sampleCtx)).toBe(true);
    expect(shouldAttachDocumentBytes("Check which page has a missing borrower signature", sampleCtx)).toBe(true);
    expect(
      shouldAttachDocumentBytes("Summarize this", { ...sampleCtx, hasDocument: false })
    ).toBe(false);
  });

  it("formats multi-turn history using Interactions API Step[] schema and extracts model_output text", () => {
    const userContent = [{ type: "text", text: "What about page 4?" }];

    // Single turn returns raw content blocks directly
    expect(buildInteractionsHistoryInput([], userContent)).toEqual(userContent);

    // Multi-turn wraps prior and current turns in user_input / model_output Steps without role
    const multi = buildInteractionsHistoryInput(
      [
        { role: "user", text: "Hi there" },
        { role: "assistant", text: "How can I help?" },
        { role: "user", text: "   " },
      ],
      userContent
    );

    expect(multi).toEqual([
      { type: "user_input", content: [{ type: "text", text: "Hi there" }] },
      { type: "model_output", content: [{ type: "text", text: "How can I help?" }] },
      { type: "user_input", content: userContent },
    ]);
    expect(multi.every((step) => !("role" in step))).toBe(true);

    const extracted = extractInteractionResult({
      steps: [
        {
          type: "model_output",
          content: [{ type: "text", text: "Page 4 looks signed." }],
        },
        {
          type: "function_call",
          id: "call_2",
          name: "jump_to_page",
          arguments: { pageNumber: 4 },
        },
      ],
    });
    expect(extracted.replyText).toBe("Page 4 looks signed.");
    expect(extracted.actions).toEqual([
      { id: "call_2", name: "jump_to_page", args: { pageNumber: 4 } },
    ]);
  });
});
