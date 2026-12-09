import type { EncompassDocument, EncompassLoanSummary } from "../../electron/types";
import type { ActiveLoanContext } from "../types/pdf";

export type EfolderPlaceholderFilter = "all" | "empty" | "populated";

export function activeLoanToSummary(loan: ActiveLoanContext | null): EncompassLoanSummary | null {
  if (!loan) return null;
  return {
    loanGuid: loan.loanGuid,
    loanNumber: loan.loanNumber,
    borrowerName: loan.borrowerName,
    loanFolder: "",
  };
}

export function sortAndFilterDocuments(
  documents: EncompassDocument[],
  query: string,
  filter: EfolderPlaceholderFilter
): EncompassDocument[] {
  const q = query.trim().toLowerCase();
  const filtered = documents.filter((doc) => {
    const count = doc.attachmentCount ?? doc.attachments?.length ?? 0;
    if (filter === "empty" && count > 0) return false;
    if (filter === "populated" && count === 0) return false;
    if (!q) return true;
    const haystack = [doc.title, doc.applicationName, doc.status]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return haystack.includes(q);
  });

  return [...filtered].sort((a, b) =>
    a.title.localeCompare(b.title, undefined, { sensitivity: "base", numeric: true })
  );
}

export function countPlaceholderBuckets(documents: EncompassDocument[]): {
  all: number;
  empty: number;
  populated: number;
} {
  let empty = 0;
  let populated = 0;
  for (const doc of documents) {
    const count = doc.attachmentCount ?? doc.attachments?.length ?? 0;
    if (count > 0) populated += 1;
    else empty += 1;
  }
  return { all: documents.length, empty, populated };
}
