import { describe, expect, it } from "vitest";
import {
  cloneTabPagesForInsert,
  closeTabAt,
  createDocumentTab,
  cycleActiveTab,
  findTabByFilePath,
  reorderTabs,
  upsertOpenedTab,
} from "../src/lib/tabManager";
import type { PageRef, SourceAsset } from "../src/types/pdf";

function makeSampleTab(
  id: string,
  name: string,
  filePath: string | null,
  pageCount = 2
) {
  const srcId = `src_${id}`;
  const asset: SourceAsset = {
    id: srcId,
    kind: "pdf",
    name,
    bytes: new Uint8Array([37, 80, 68, 70]),
    mimeType: "application/pdf",
  };
  const pages: PageRef[] = Array.from({ length: pageCount }, (_, i) => ({
    id: `pg_${id}_${i}`,
    sourceId: srcId,
    sourcePageIndex: i,
    baseRotation: 0,
    rotationDelta: 0,
    widthPt: 612,
    heightPt: 792,
    annotations:
      i === 0
        ? [
            {
              id: `ann_${id}`,
              kind: "text",
              x: 0.1,
              y: 0.2,
              width: 0.2,
              height: 0.05,
              text: `Note ${id}`,
            },
          ]
        : [],
  }));
  return createDocumentTab({
    id,
    sources: new Map([[srcId, asset]]),
    pages,
    documentName: name,
    documentPath: filePath,
    activeLoan: null,
  });
}

describe("tabManager", () => {
  it("appends new tabs and reuses existing tab when reopening the same file path", () => {
    const t1 = makeSampleTab("t1", "ClosingDisclosure.pdf", "/tmp/ClosingDisclosure.pdf", 3);
    const t2 = makeSampleTab("t2", "TitleCommitment.pdf", "/tmp/TitleCommitment.pdf", 1);

    expect(t1.showThumbnails).toBe(true);
    expect(t2.showThumbnails).toBe(false);

    const s1 = upsertOpenedTab([], t1);
    expect(s1.tabs).toHaveLength(1);
    expect(s1.activeTabId).toBe("t1");
    expect(s1.reusedExisting).toBe(false);

    const s2 = upsertOpenedTab(s1.tabs, t2);
    expect(s2.tabs).toHaveLength(2);
    expect(s2.activeTabId).toBe("t2");

    const dupT1 = makeSampleTab("t1_dup", "ClosingDisclosure.pdf", " /tmp/ClosingDisclosure.pdf ", 3);
    const s3 = upsertOpenedTab(s2.tabs, dupT1);
    expect(s3.tabs).toHaveLength(2);
    expect(s3.activeTabId).toBe("t1");
    expect(s3.reusedExisting).toBe(true);

    // Null file paths are never coalesced into an existing tab
    const unsavedA = makeSampleTab("u1", "EncompassA.pdf", null, 1);
    const unsavedB = makeSampleTab("u2", "EncompassB.pdf", null, 1);
    expect(findTabByFilePath([unsavedA], null)).toBeUndefined();
    const s4 = upsertOpenedTab([unsavedA], unsavedB);
    expect(s4.tabs).toHaveLength(2);
    expect(s4.activeTabId).toBe("u2");
  });

  it("closes middle, last, inactive, and final tabs cleanly", () => {
    const t1 = makeSampleTab("t1", "One.pdf", "/One.pdf");
    const t2 = makeSampleTab("t2", "Two.pdf", "/Two.pdf");
    const t3 = makeSampleTab("t3", "Three.pdf", "/Three.pdf");

    // Closing non-active tab keeps activeTabId unchanged
    const rInactive = closeTabAt([t1, t2, t3], "t2", "t1");
    expect(rInactive.tabs.map((t) => t.id)).toEqual(["t2", "t3"]);
    expect(rInactive.activeTabId).toBe("t2");

    // Closing active middle tab focuses neighbor at same index
    const rMiddle = closeTabAt([t1, t2, t3], "t2", "t2");
    expect(rMiddle.tabs.map((t) => t.id)).toEqual(["t1", "t3"]);
    expect(rMiddle.activeTabId).toBe("t3");

    // Closing active last tab steps back to previous tab
    const rLast = closeTabAt([t1, t2, t3], "t3", "t3");
    expect(rLast.tabs.map((t) => t.id)).toEqual(["t1", "t2"]);
    expect(rLast.activeTabId).toBe("t2");

    // Closing sole remaining tab yields empty list and null activeTabId
    const rFinal = closeTabAt([t1], "t1", "t1");
    expect(rFinal.tabs).toHaveLength(0);
    expect(rFinal.activeTabId).toBeNull();
  });

  it("cycles and reorders tabs accurately", () => {
    const t1 = makeSampleTab("t1", "One.pdf", "/One.pdf");
    const t2 = makeSampleTab("t2", "Two.pdf", "/Two.pdf");
    const t3 = makeSampleTab("t3", "Three.pdf", "/Three.pdf");

    expect(cycleActiveTab([t1, t2, t3], "t3", 1)).toBe("t1");
    expect(cycleActiveTab([t1, t2, t3], "t1", -1)).toBe("t3");
    expect(cycleActiveTab([], null, 1)).toBeNull();

    const reordered = reorderTabs([t1, t2, t3], "t3", "t1");
    expect(reordered.map((t) => t.id)).toEqual(["t3", "t1", "t2"]);
  });

  it("clones tab pages and source assets with fresh independent IDs for combining", () => {
    const sourceTab = makeSampleTab("t2", "Addendum.pdf", "/Addendum.pdf", 2);
    const { clonedSources, clonedPages } = cloneTabPagesForInsert(sourceTab);

    expect(clonedSources).toHaveLength(1);
    expect(clonedPages).toHaveLength(2);
    expect(clonedSources[0].id).not.toBe("src_t2");
    expect(clonedPages[0].sourceId).toBe(clonedSources[0].id);
    expect(clonedPages[0].id).not.toBe(sourceTab.pages[0].id);
    expect(clonedPages[0].annotations[0].id).not.toBe(sourceTab.pages[0].annotations[0].id);
    expect(clonedPages[0].annotations[0].text).toBe("Note t2");
  });
});
