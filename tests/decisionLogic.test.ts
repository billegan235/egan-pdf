import { describe, expect, it } from "vitest";
import {
  NONE_OPTION_KEY,
  buildEfolderChoiceCriteria,
  interpretEfolderChoiceAnswer,
  isDecisionModelNotFoundError,
  type EfolderCandidateDoc,
} from "../electron/decisionLogic";

function makeDocs(): EfolderCandidateDoc[] {
  return [
    { id: "doc-1", title: "1003 URLA Application", attachmentCount: 2, status: "Received" },
    { id: "doc-2", title: "W-2 (2025)", attachmentCount: 0, applicationName: "John Borrower" },
    { id: "doc-3", title: "Bank Statements (2 Months)", attachmentCount: 0 },
  ];
}

describe("decisionLogic (Egan PDF Desktop)", () => {
  it("prioritizes empty placeholders first and always includes __none__", () => {
    const built = buildEfolderChoiceCriteria(makeDocs());
    expect(built).not.toBeNull();
    if (!built) return;

    const keys = Object.keys(built.criteria);
    expect(keys).toEqual(["doc_0", "doc_1", "doc_2", NONE_OPTION_KEY]);
    expect(built.keyToDoc.get("doc_0")?.id).toBe("doc-2");
    expect(built.keyToDoc.get("doc_1")?.id).toBe("doc-3");
    expect(built.keyToDoc.get("doc_2")?.id).toBe("doc-1");
    expect(built.criteria.doc_0).toContain("Empty");
    expect(built.criteria.doc_2).toContain("2 files");
  });

  it("caps placeholder criteria at maxOptions plus __none__", () => {
    const many = Array.from({ length: 120 }, (_, i) => ({
      id: `d-${i}`,
      title: `Placeholder ${i}`,
      attachmentCount: 0,
    }));
    const built = buildEfolderChoiceCriteria(many, 10);
    expect(built?.keyToDoc.size).toBe(10);
    expect(Object.keys(built?.criteria || {})).toHaveLength(11);
  });

  it("returns null for empty or invalid document lists", () => {
    expect(buildEfolderChoiceCriteria([])).toBeNull();
    expect(buildEfolderChoiceCriteria([{ id: "", title: "   " }])).toBeNull();
  });

  it("matches only when confidence meets 0.75 threshold and skips __none__", () => {
    const built = buildEfolderChoiceCriteria(makeDocs())!;
    expect(
      interpretEfolderChoiceAnswer(
        { type: "choice", choice: "doc_0", confidence: 0.91, probabilities: { doc_0: 0.91 } },
        built.keyToDoc
      )
    ).toEqual({
      matched: true,
      documentId: "doc-2",
      documentTitle: "W-2 (2025)",
      confidence: 0.91,
    });

    const borderline = interpretEfolderChoiceAnswer(
      { type: "choice", choice: "doc_0", confidence: 0.62, probabilities: { doc_0: 0.62 } },
      built.keyToDoc
    );
    expect(borderline.matched).toBe(false);
    expect(borderline.confidence).toBe(0.62);

    const noneChoice = interpretEfolderChoiceAnswer(
      { type: "choice", choice: NONE_OPTION_KEY, confidence: 0.96, probabilities: {} },
      built.keyToDoc
    );
    expect(noneChoice).toEqual({ matched: false, confidence: 0.96 });

    expect(interpretEfolderChoiceAnswer(null, built.keyToDoc)).toEqual({
      matched: false,
      confidence: 0,
    });
  });

  it("detects 404 model-not-found errors without misclassifying other failures", () => {
    expect(isDecisionModelNotFoundError({ status: 404 })).toBe(true);
    expect(isDecisionModelNotFoundError(new Error("404 NOT_FOUND: models/gemini-decision-2"))).toBe(
      true
    );
    expect(isDecisionModelNotFoundError(new Error("401 Unauthorized API key"))).toBe(false);
  });
});
