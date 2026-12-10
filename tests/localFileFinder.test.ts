import { describe, expect, it } from "vitest";
import {
  isIndexableCandidateFile,
  isPathWithinApprovedFolders,
  preRankLocalCandidates,
  type LocalCandidateFile,
} from "../electron/localFileFinderLogic";

describe("localFileFinderLogic", () => {
  it("enforces strict approved-folder containment and blocks sibling prefix or traversal escapes", () => {
    const approved = ["/Users/bill/Downloads", "/Users/bill/Documents"];

    expect(
      isPathWithinApprovedFolders("/Users/bill/Downloads/Smith/Paystub.pdf", approved, false)
    ).toBe(true);
    expect(isPathWithinApprovedFolders("/Users/bill/Documents/Note.docx", approved, false)).toBe(
      true
    );

    // Prefix collision must NOT match Documents2
    expect(
      isPathWithinApprovedFolders("/Users/bill/Documents2/Secret.pdf", approved, false)
    ).toBe(false);
    // Path traversal escaping Downloads must NOT match
    expect(
      isPathWithinApprovedFolders("/Users/bill/Downloads/../Desktop/Private.pdf", approved, false)
    ).toBe(false);
  });

  it("filters to supported document and image extensions while ignoring hidden files", () => {
    expect(isIndexableCandidateFile("/Users/bill/Downloads/Closing.pdf")).toBe(true);
    expect(isIndexableCandidateFile("/Users/bill/Downloads/Letter.docx")).toBe(true);
    expect(isIndexableCandidateFile("/Users/bill/Downloads/Photo.HEIC")).toBe(true);
    expect(isIndexableCandidateFile("/Users/bill/Downloads/.DS_Store")).toBe(false);
    expect(isIndexableCandidateFile("/Users/bill/Downloads/script.sh")).toBe(false);
  });

  it("pre-ranks candidate files using filename, folder, and snippet relevance", () => {
    const now = Date.now();
    const candidates: LocalCandidateFile[] = [
      {
        path: "/Users/bill/Downloads/RandomInvoice.pdf",
        name: "RandomInvoice.pdf",
        folder: "/Users/bill/Downloads",
        sizeBytes: 12000,
        modifiedAt: now,
      },
      {
        path: "/Users/bill/Documents/John Smith/Scan_0042.pdf",
        name: "Scan_0042.pdf",
        folder: "/Users/bill/Documents/John Smith",
        sizeBytes: 42000,
        modifiedAt: now - 3600_000,
        snippet: "Earnings Statement / Paystub for John Smith",
      },
    ];

    const ranked = preRankLocalCandidates(candidates, "John Smith paystub", 5);
    expect(ranked[0].name).toBe("Scan_0042.pdf");
  });
});
