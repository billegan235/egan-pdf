import { describe, expect, it } from "vitest";
import type { EncompassDocument } from "../electron/types";
import {
  activeLoanToSummary,
  countPlaceholderBuckets,
  sortAndFilterDocuments,
} from "../src/lib/efolderHelpers";

const SAMPLE_DOCS: EncompassDocument[] = [
  { id: "d2", title: "Title Commitment", attachmentCount: 1, status: "Added" },
  { id: "d1", title: "Appraisal", attachmentCount: 0, status: "Requested" },
  {
    id: "d3",
    title: "1003 URLA",
    applicationName: "Smith / Smith",
    attachmentCount: 2,
    status: "Reviewed",
  },
  { id: "d4", title: "Closing Disclosure", attachments: [] },
];

describe("efolderHelpers", () => {
  it("counts empty vs populated document placeholders", () => {
    expect(countPlaceholderBuckets(SAMPLE_DOCS)).toEqual({
      all: 4,
      empty: 2,
      populated: 2,
    });
  });

  it("sorts placeholders alphabetically and filters by empty/populated and query", () => {
    const allSorted = sortAndFilterDocuments(SAMPLE_DOCS, "", "all");
    expect(allSorted.map((d) => d.title)).toEqual([
      "1003 URLA",
      "Appraisal",
      "Closing Disclosure",
      "Title Commitment",
    ]);

    const emptyOnly = sortAndFilterDocuments(SAMPLE_DOCS, "", "empty");
    expect(emptyOnly.map((d) => d.id)).toEqual(["d1", "d4"]);

    const populatedOnly = sortAndFilterDocuments(SAMPLE_DOCS, "", "populated");
    expect(populatedOnly.map((d) => d.id)).toEqual(["d3", "d2"]);

    const queried = sortAndFilterDocuments(SAMPLE_DOCS, "smith", "all");
    expect(queried.map((d) => d.id)).toEqual(["d3"]);
  });

  it("converts active loan context cleanly", () => {
    expect(activeLoanToSummary(null)).toBeNull();
    expect(
      activeLoanToSummary({
        loanGuid: "g-1",
        loanNumber: "2026123",
        borrowerName: "Jane Doe",
      })
    ).toEqual({
      loanGuid: "g-1",
      loanNumber: "2026123",
      borrowerName: "Jane Doe",
      loanFolder: "",
    });
  });
});
