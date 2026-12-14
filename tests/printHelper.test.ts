import { describe, expect, it } from "vitest";
import {
  formatPrintJobTitle,
  getPrintDpiScale,
  getPrintImageFormat,
  isLandscapePage,
  parsePageRange,
  resolvePagesToPrint,
} from "../src/lib/printHelper";

describe("printHelper", () => {
  it("picks fast JPEG scaling for fallback printing", () => {
    expect(getPrintDpiScale(1)).toBe(2.0);
    expect(getPrintDpiScale(25)).toBe(2.0);
    expect(getPrintDpiScale(26)).toBe(1.6);
    expect(getPrintImageFormat(5)).toEqual({ mime: "image/jpeg", quality: 0.92 });
    expect(getPrintImageFormat(40)).toEqual({ mime: "image/jpeg", quality: 0.92 });
  });

  it("detects landscape orientation beyond a 1pt margin", () => {
    expect(isLandscapePage(612, 792)).toBe(false);
    expect(isLandscapePage(792, 612)).toBe(true);
    expect(isLandscapePage(612.5, 612)).toBe(false);
  });

  it("formats fallback print job titles cleanly", () => {
    expect(formatPrintJobTitle("  Closing_Package.pdf  ")).toBe("Closing_Package.pdf");
    expect(formatPrintJobTitle("   ")).toBe("Egan PDF Document");
  });

  it("parses valid single pages, ranges, reversed ranges, and duplicates", () => {
    expect(parsePageRange("1-3, 5, 10-8, 3", 12)).toEqual({
      ok: true,
      pages: [1, 2, 3, 5, 8, 9, 10],
    });
    expect(parsePageRange(" 4 ; 2 ", 6)).toEqual({
      ok: true,
      pages: [2, 4],
    });
  });

  it("rejects out-of-range or malformed page ranges with clear errors", () => {
    expect(parsePageRange("", 10).ok).toBe(false);
    expect(parsePageRange("13", 12)).toEqual({
      ok: false,
      error: "Page 13 is out of range (1–12).",
    });
    expect(parsePageRange("1-99", 12)).toEqual({
      ok: false,
      error: 'Range "1-99" is out of range (1–12).',
    });
    expect(parsePageRange("abc", 12)).toEqual({
      ok: false,
      error: 'Invalid page syntax "abc". Use numbers or ranges like 1-3, 5.',
    });
  });

  it("resolves all, current, selected, and custom print scopes", () => {
    expect(resolvePagesToPrint("all", 3, 2, [], "")).toEqual({ ok: true, pages: [1, 2, 3] });
    expect(resolvePagesToPrint("current", 10, 4, [], "")).toEqual({ ok: true, pages: [4] });
    expect(resolvePagesToPrint("selected", 10, 1, [7, 2, 7], "")).toEqual({
      ok: true,
      pages: [2, 7],
    });
    expect(resolvePagesToPrint("selected", 10, 1, [], "").ok).toBe(false);
    expect(resolvePagesToPrint("custom", 10, 1, [], "2-4, 9")).toEqual({
      ok: true,
      pages: [2, 3, 4, 9],
    });
  });
});
