import { describe, expect, it } from "vitest";
import { PDFDocument, rgb } from "pdf-lib";
import {
  buildPdfBytes,
  createImagePageRef,
  deletePagesByIds,
  insertPagesAt,
  loadPdfPages,
  movePagesToGap,
  movePagesToPosition,
  nextId,
  reorderPages,
  replacePageAt,
  rotatePagesByIds,
  sanitizeWinAnsiText,
  splitPdfByCutIndices,
} from "../src/lib/pdfEngine";
import type { SourceAsset } from "../src/types/pdf";

// Valid 1x1 red PNG
const TINY_PNG_BYTES = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64"
  )
);

async function makeTestPdf(pageCount: number, withFormField = false): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i++) {
    const page = doc.addPage([612, 792]);
    page.drawText(`Page ${i + 1}`, { x: 50, y: 740, size: 14, color: rgb(0, 0, 0) });
    if (withFormField && i === 0) {
      const form = doc.getForm();
      const field = form.createTextField("borrower_name");
      field.setText("Jane Doe");
      field.addToPage(page, { x: 50, y: 680, width: 200, height: 24 });
    }
  }
  return await doc.save();
}

describe("pdfEngine", () => {
  it("loads pages and performs one-click PDF & image page replacement", async () => {
    const mainBytes = await makeTestPdf(5);
    const sigBytes = await makeTestPdf(1);
    const mainId = nextId("src");
    const sigId = nextId("src");
    const imgId = nextId("src");

    const sources = new Map<string, SourceAsset>([
      [mainId, { id: mainId, kind: "pdf", name: "package.pdf", bytes: mainBytes, mimeType: "application/pdf" }],
      [sigId, { id: sigId, kind: "pdf", name: "sig.pdf", bytes: sigBytes, mimeType: "application/pdf" }],
      [imgId, { id: imgId, kind: "image", name: "scan.png", bytes: TINY_PNG_BYTES, mimeType: "image/png" }],
    ]);

    const pages = await loadPdfPages(mainId, mainBytes);
    expect(pages).toHaveLength(5);

    // Replace page 3 with a scanned PDF signature page
    const sigPages = await loadPdfPages(sigId, sigBytes);
    const afterPdfReplace = replacePageAt(pages, 2, sigPages, false);
    expect(afterPdfReplace).toHaveLength(5);
    expect(afterPdfReplace[2].sourceId).toBe(sigId);

    // Replace page 5 with a PNG image scan (auto-sized to Letter 612x792)
    const imgPage = createImagePageRef(imgId, 300, 400);
    const afterImgReplace = replacePageAt(afterPdfReplace, 4, [imgPage], true);
    expect(afterImgReplace[4].widthPt).toBe(612);
    expect(afterImgReplace[4].heightPt).toBe(792);

    const outBytes = await buildPdfBytes(sources, afterImgReplace);
    const reloaded = await PDFDocument.load(outBytes);
    expect(reloaded.getPageCount()).toBe(5);
    expect(reloaded.getPage(4).getSize()).toEqual({ width: 612, height: 792 });
  });

  it("inserts, deletes, reorders, and rotates pages accurately", async () => {
    const mainBytes = await makeTestPdf(4);
    const extraBytes = await makeTestPdf(2);
    const mainId = nextId("src");
    const extraId = nextId("src");

    const sources = new Map<string, SourceAsset>([
      [mainId, { id: mainId, kind: "pdf", name: "main.pdf", bytes: mainBytes, mimeType: "application/pdf" }],
      [extraId, { id: extraId, kind: "pdf", name: "extra.pdf", bytes: extraBytes, mimeType: "application/pdf" }],
    ]);

    let pages = await loadPdfPages(mainId, mainBytes);
    const extraPages = await loadPdfPages(extraId, extraBytes);

    // Insert 2 pages after page 2 -> 6 pages
    pages = insertPagesAt(pages, 2, extraPages);
    expect(pages).toHaveLength(6);

    // Delete page 1 -> 5 pages
    pages = deletePagesByIds(pages, new Set([pages[0].id]));
    expect(pages).toHaveLength(5);

    // Reorder last page to front
    const lastId = pages[4].id;
    pages = reorderPages(pages, 4, 0);
    expect(pages[0].id).toBe(lastId);

    // Rotate page 1 by 90 degrees
    pages = rotatePagesByIds(pages, new Set([pages[0].id]), 90);
    expect(pages[0].rotationDelta).toBe(90);

    const outBytes = await buildPdfBytes(sources, pages);
    const reloaded = await PDFDocument.load(outBytes);
    expect(reloaded.getPageCount()).toBe(5);
    expect(reloaded.getPage(0).getRotation().angle).toBe(90);
  });

  it("splits a document by visual cut indices", async () => {
    const mainBytes = await makeTestPdf(6);
    const mainId = nextId("src");
    const sources = new Map<string, SourceAsset>([
      [mainId, { id: mainId, kind: "pdf", name: "closing.pdf", bytes: mainBytes, mimeType: "application/pdf" }],
    ]);
    const pages = await loadPdfPages(mainId, mainBytes);

    // Cut after page 2 (index 1) and page 4 (index 3) -> 3 chunks of 2 pages each
    const parts = await splitPdfByCutIndices(sources, pages, [1, 3], "closing.pdf");
    expect(parts).toHaveLength(3);
    for (const part of parts) {
      const doc = await PDFDocument.load(part.bytes);
      expect(doc.getPageCount()).toBe(2);
    }
  });

  it("applies annotations (text, signature PNG, whiteout, redact) and flattens forms", async () => {
    const mainBytes = await makeTestPdf(1, true);
    const mainId = nextId("src");
    const sources = new Map<string, SourceAsset>([
      [mainId, { id: mainId, kind: "pdf", name: "form.pdf", bytes: mainBytes, mimeType: "application/pdf" }],
    ]);
    const pages = await loadPdfPages(mainId, mainBytes);
    pages[0].annotations = [
      { id: "a1", kind: "text", x: 0.1, y: 0.2, width: 0.2, height: 0.04, text: "Verified", fontSize: 12 },
      { id: "a2", kind: "date", x: 0.1, y: 0.3, width: 0.15, height: 0.04, text: "12/09/2026", fontSize: 12 },
      {
        id: "a3",
        kind: "signature",
        x: 0.5,
        y: 0.7,
        width: 0.2,
        height: 0.08,
        imageDataUrl: `data:image/png;base64,${Buffer.from(TINY_PNG_BYTES).toString("base64")}`,
      },
      { id: "a4", kind: "whiteout", x: 0.2, y: 0.5, width: 0.1, height: 0.03 },
      { id: "a5", kind: "redact", x: 0.2, y: 0.6, width: 0.1, height: 0.03 },
    ];

    const outBytes = await buildPdfBytes(sources, pages, { flatten: true });
    const reloaded = await PDFDocument.load(outBytes);
    expect(reloaded.getPageCount()).toBe(1);
    expect(reloaded.getForm().getFields()).toHaveLength(0);
  });

  it("exports highlight, line, rectangle, and circle annotations (outline and shaded fill)", async () => {
    const mainBytes = await makeTestPdf(1);
    const mainId = nextId("src");
    const sources = new Map<string, SourceAsset>([
      [mainId, { id: mainId, kind: "pdf", name: "markup.pdf", bytes: mainBytes, mimeType: "application/pdf" }],
    ]);
    const pages = await loadPdfPages(mainId, mainBytes);
    pages[0].annotations = [
      { id: "h1", kind: "highlight", x: 0.1, y: 0.1, width: 0.5, height: 0.04, color: "#fde047", opacity: 0.4 },
      { id: "l1", kind: "line", x: 0.1, y: 0.2, x2: 0.7, y2: 0.25, width: 0.6, height: 0.05, color: "#dc2626", strokeWidth: 2.5 },
      { id: "r1", kind: "rectangle", x: 0.1, y: 0.3, width: 0.3, height: 0.1, color: "#2563eb", filled: false, strokeWidth: 2 },
      { id: "r2", kind: "rectangle", x: 0.5, y: 0.3, width: 0.3, height: 0.1, color: "#16a34a", filled: true, fillColor: "#16a34a", opacity: 0.22 },
      { id: "c1", kind: "circle", x: 0.1, y: 0.5, width: 0.2, height: 0.15, color: "#d97706", filled: false, strokeWidth: 2.5 },
      { id: "c2", kind: "circle", x: 0.4, y: 0.5, width: 0.2, height: 0.15, color: "#dc2626", filled: true, fillColor: "#dc2626", opacity: 0.22 },
    ];

    const outBytes = await buildPdfBytes(sources, pages);
    const reloaded = await PDFDocument.load(outBytes);
    expect(reloaded.getPageCount()).toBe(1);
    expect(outBytes.byteLength).toBeGreaterThan(mainBytes.byteLength);
  });

  it("moves single and multi-page selections to exact 1-based positions and inter-page gaps", async () => {
    const mainBytes = await makeTestPdf(5);
    const mainId = nextId("src");
    const pages = await loadPdfPages(mainId, mainBytes);
    const ids = pages.map((p) => p.id);

    // Move Page 1 to Page 5 (past end clamp still lands cleanly at Page 5)
    const movedToEnd = movePagesToPosition(pages, new Set([ids[0]]), 110);
    expect(movedToEnd.map((p) => p.id)).toEqual([ids[1], ids[2], ids[3], ids[4], ids[0]]);

    // Move Page 5 to Page 1
    const movedToFirst = movePagesToPosition(pages, new Set([ids[4]]), 1);
    expect(movedToFirst.map((p) => p.id)).toEqual([ids[4], ids[0], ids[1], ids[2], ids[3]]);

    // Move Page 2 to Page 4
    const movedForward = movePagesToPosition(pages, new Set([ids[1]]), 4);
    expect(movedForward.map((p) => p.id)).toEqual([ids[0], ids[2], ids[3], ids[1], ids[4]]);

    // Move multi-page selection (Pages 1 & 2) to position 4 -> ends up after remaining [3, 4]
    const movedBlock = movePagesToPosition(pages, new Set([ids[0], ids[1]]), 4);
    expect(movedBlock.map((p) => p.id)).toEqual([ids[2], ids[3], ids[4], ids[0], ids[1]]);

    // Move Page 1 into gap between Page 3 & 4 (gapIndex = 3)
    const gapMiddle = movePagesToGap(pages, new Set([ids[0]]), 3);
    expect(gapMiddle.map((p) => p.id)).toEqual([ids[1], ids[2], ids[0], ids[3], ids[4]]);

    // Move Pages 4 & 5 to before Page 1 (gapIndex = 0)
    const gapStart = movePagesToGap(pages, new Set([ids[3], ids[4]]), 0);
    expect(gapStart.map((p) => p.id)).toEqual([ids[3], ids[4], ids[0], ids[1], ids[2]]);
  });

  it("sanitizes smart quotes and exports text annotations without failing", async () => {
    expect(sanitizeWinAnsiText("Bill’s “Closing” — Note…")).toBe(`Bill's "Closing" - Note...`);
    const mainBytes = await makeTestPdf(1);
    const mainId = nextId("src");
    const sources = new Map<string, SourceAsset>([
      [mainId, { id: mainId, kind: "pdf", name: "text.pdf", bytes: mainBytes, mimeType: "application/pdf" }],
    ]);
    const pages = await loadPdfPages(mainId, mainBytes);
    pages[0].annotations = [
      {
        id: "t1",
        kind: "text",
        x: 0.12,
        y: 0.2,
        width: 0.35,
        height: 0.042,
        text: "Bill’s “Closing” — Verified",
        fontSize: 12,
        color: "#0f172a",
      },
    ];
    const outBytes = await buildPdfBytes(sources, pages);
    const reloaded = await PDFDocument.load(outBytes);
    expect(reloaded.getPageCount()).toBe(1);
    expect(outBytes.byteLength).toBeGreaterThan(mainBytes.byteLength);
  });
});
