/**
 * Pure helpers for saving custom page ranges directly as a new PDF file
 * (without routing through the OS print pipeline or Microsoft Print to PDF).
 */

export function sanitizeSuggestedPdfFilename(rawName: string): string {
  const withoutPdf = rawName.trim().replace(/\.pdf$/i, "");
  const cleaned = withoutPdf
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f/\\?%*:|"<>]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/^[.\s-]+|[.\s-]+$/g, "")
    .trim();
  const safeStem = (cleaned || "document").slice(0, 160).replace(/[.\s-]+$/g, "") || "document";
  return `${safeStem}.pdf`;
}

export function formatPageRangeSuffix(pageNumbers: number[]): string {
  const uniqueSorted = Array.from(
    new Set(pageNumbers.filter((n) => Number.isInteger(n) && n >= 1))
  ).sort((a, b) => a - b);

  if (uniqueSorted.length === 0) return "pages";

  const ranges: string[] = [];
  let start = uniqueSorted[0];
  let end = uniqueSorted[0];

  for (let i = 1; i < uniqueSorted.length; i += 1) {
    const n = uniqueSorted[i];
    if (n === end + 1) {
      end = n;
    } else {
      ranges.push(start === end ? `${start}` : `${start}-${end}`);
      start = n;
      end = n;
    }
  }
  ranges.push(start === end ? `${start}` : `${start}-${end}`);

  return `p${ranges.join("_")}`;
}

export function formatPageRangeInput(pageNumbers: number[]): string {
  const uniqueSorted = Array.from(
    new Set(pageNumbers.filter((n) => Number.isInteger(n) && n >= 1))
  ).sort((a, b) => a - b);

  if (uniqueSorted.length === 0) return "";

  const ranges: string[] = [];
  let start = uniqueSorted[0];
  let end = uniqueSorted[0];

  for (let i = 1; i < uniqueSorted.length; i += 1) {
    const n = uniqueSorted[i];
    if (n === end + 1) {
      end = n;
    } else {
      ranges.push(start === end ? `${start}` : `${start}-${end}`);
      start = n;
      end = n;
    }
  }
  ranges.push(start === end ? `${start}` : `${start}-${end}`);

  return ranges.join(", ");
}

export function buildSuggestedPagesFilename(
  documentName: string,
  pageNumbers: number[],
  totalPages: number
): string {
  const sanitizedFull = sanitizeSuggestedPdfFilename(documentName);
  const stem = sanitizedFull.replace(/\.pdf$/i, "");
  const uniqueSorted = Array.from(
    new Set(pageNumbers.filter((n) => Number.isInteger(n) && n >= 1 && n <= totalPages))
  ).sort((a, b) => a - b);

  if (totalPages > 0 && uniqueSorted.length === totalPages) {
    return `${stem}-copy.pdf`;
  }
  return `${stem}-${formatPageRangeSuffix(uniqueSorted)}.pdf`;
}

export function selectPagesByOneBasedNumbers<T>(pages: T[], pageNumbers: number[]): T[] {
  const out: T[] = [];
  for (const num of pageNumbers) {
    if (Number.isInteger(num) && num >= 1 && num <= pages.length) {
      out.push(pages[num - 1]);
    }
  }
  return out;
}
