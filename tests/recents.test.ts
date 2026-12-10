import { describe, expect, it } from "vitest";
import {
  MAX_RECENT_FILES,
  formatRecentFolder,
  formatRelativeTime,
  removeRecentFile,
  sanitizeRecentFiles,
  upsertRecentFile,
} from "../electron/recentsLogic";
import type { RecentFileEntry } from "../electron/types";

describe("recentsLogic", () => {
  it("caps recent files at 20 and drops the oldest entry when a 21st is added", () => {
    let list: RecentFileEntry[] = [];
    for (let i = 1; i <= 21; i++) {
      list = upsertRecentFile(list, `/docs/Closing-${i}.pdf`, `Closing-${i}.pdf`, i * 1000);
    }
    expect(MAX_RECENT_FILES).toBe(20);
    expect(list).toHaveLength(20);
    expect(list[0].path).toBe("/docs/Closing-21.pdf");
    expect(list[19].path).toBe("/docs/Closing-2.pdf");
    expect(list.some((e) => e.path === "/docs/Closing-1.pdf")).toBe(false);
  });

  it("deduplicates and moves reopened files to the top (macOS exact & Windows case-insensitive)", () => {
    let macList: RecentFileEntry[] = [
      { path: "/docs/A.pdf", name: "A.pdf", openedAt: 100 },
      { path: "/docs/B.pdf", name: "B.pdf", openedAt: 50 },
    ];
    macList = upsertRecentFile(macList, "/docs/B.pdf", "B.pdf", 200, 20, false);
    expect(macList).toEqual([
      { path: "/docs/B.pdf", name: "B.pdf", openedAt: 200 },
      { path: "/docs/A.pdf", name: "A.pdf", openedAt: 100 },
    ]);

    let winList: RecentFileEntry[] = [
      { path: "C:\\Loans\\Borrower.pdf", name: "Borrower.pdf", openedAt: 100 },
      { path: "C:\\Loans\\Title.pdf", name: "Title.pdf", openedAt: 50 },
    ];
    winList = upsertRecentFile(winList, "c:\\loans\\title.pdf", undefined, 300, 20, true);
    expect(winList).toHaveLength(2);
    expect(winList[0]).toEqual({
      path: "c:\\loans\\title.pdf",
      name: "title.pdf",
      openedAt: 300,
    });
  });

  it("removes only the targeted file path", () => {
    const initial: RecentFileEntry[] = [
      { path: "/docs/One.pdf", name: "One.pdf", openedAt: 200 },
      { path: "/docs/Two.pdf", name: "Two.pdf", openedAt: 100 },
    ];
    const next = removeRecentFile(initial, "/docs/One.pdf");
    expect(next).toEqual([{ path: "/docs/Two.pdf", name: "Two.pdf", openedAt: 100 }]);
  });

  it("sanitizes malformed JSON payloads, ignores invalid items, and enforces cap", () => {
    expect(sanitizeRecentFiles("not-an-array")).toEqual([]);
    const raw = [
      null,
      { path: "" },
      { name: "NoPath.pdf" },
      { path: "/Users/williamegan/Downloads/First.pdf", openedAt: 500 },
      { path: "/Users/williamegan/Downloads/First.pdf", name: "Dup.pdf", openedAt: 999 },
      ...Array.from({ length: 25 }, (_, i) => ({
        path: `/tmp/Item-${i}.pdf`,
        name: `Item-${i}.pdf`,
        openedAt: 100 + i,
      })),
    ];
    const cleaned = sanitizeRecentFiles(raw);
    expect(cleaned).toHaveLength(20);
    expect(cleaned[0]).toEqual({
      path: "/Users/williamegan/Downloads/First.pdf",
      name: "First.pdf",
      openedAt: 500,
    });
  });

  it("formats macOS, Windows, and relative timestamps cleanly", () => {
    expect(formatRecentFolder("/Users/williamegan/Downloads/Loan.pdf")).toBe("~/Downloads");
    expect(formatRecentFolder("C:\\Users\\Rachel\\Desktop\\Package.pdf")).toBe("~\\Desktop");
    expect(formatRecentFolder("/a/very/deep/nested/folder/structure/with/lots/of/parts/Doc.pdf")).toBe(
      "…/of/parts"
    );

    const base = 1_700_000_000_000;
    expect(formatRelativeTime(base - 20_000, base)).toBe("Just now");
    expect(formatRelativeTime(base - 5 * 60_000, base)).toBe("5m ago");
    expect(formatRelativeTime(base - 3 * 3_600_000, base)).toBe("3h ago");
  });
});
