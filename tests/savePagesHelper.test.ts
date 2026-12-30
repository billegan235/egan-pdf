import { describe, expect, it } from "vitest";
import {
  buildSuggestedPagesFilename,
  formatPageRangeInput,
  formatPageRangeSuffix,
  sanitizeSuggestedPdfFilename,
  selectPagesByOneBasedNumbers,
} from "../src/lib/savePagesHelper";

describe("savePagesHelper", () => {
  it("sanitizes suggested PDF filenames for Windows and macOS save dialogs", () => {
    expect(sanitizeSuggestedPdfFilename('2026: Loan/Packet *?"<>|.pdf')).toBe(
      "2026- Loan-Packet.pdf"
    );
    expect(sanitizeSuggestedPdfFilename("Closing Package")).toBe("Closing Package.pdf");
    expect(sanitizeSuggestedPdfFilename("   ...   ")).toBe("document.pdf");
    expect(sanitizeSuggestedPdfFilename("")).toBe("document.pdf");
  });

  it("formats compact range suffixes from sorted, unsorted, and duplicate page numbers", () => {
    expect(formatPageRangeSuffix([4])).toBe("p4");
    expect(formatPageRangeSuffix([2, 3, 4, 5, 6])).toBe("p2-6");
    expect(formatPageRangeSuffix([9, 1, 8, 3, 2, 5, 2, 0, -1])).toBe("p1-3_5_8-9");
    expect(formatPageRangeInput([9, 1, 8, 3, 2, 5, 2])).toBe("1-3, 5, 8-9");
  });

  it("builds suggested filenames for subsets, full copies, and messy titles", () => {
    expect(buildSuggestedPagesFilename("Contract.pdf", [2, 3, 4, 5, 6], 26)).toBe(
      "Contract-p2-6.pdf"
    );
    expect(buildSuggestedPagesFilename("Contract.pdf", [1, 2, 3], 3)).toBe("Contract-copy.pdf");
    expect(buildSuggestedPagesFilename("Purchase: 123/Main?.pdf", [2, 4, 5], 10)).toBe(
      "Purchase- 123-Main-p2_4-5.pdf"
    );
  });

  it("selects pages strictly in the requested 1-based order and skips out-of-range numbers", () => {
    const pages = ["p1", "p2", "p3", "p4", "p5", "p6"];
    expect(selectPagesByOneBasedNumbers(pages, [2, 3, 4, 5, 6])).toEqual([
      "p2",
      "p3",
      "p4",
      "p5",
      "p6",
    ]);
    expect(selectPagesByOneBasedNumbers(pages, [0, 3, 99, 6, 1.5])).toEqual(["p3", "p6"]);
  });
});
