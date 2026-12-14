import { describe, expect, it } from "vitest";
import {
  formatPrintJobTitle,
  getPrintDpiScale,
  getPrintImageFormat,
  isLandscapePage,
} from "../src/lib/printHelper";

describe("printHelper", () => {
  it("picks crisp DPI scaling that steps down for large packets", () => {
    expect(getPrintDpiScale(1)).toBe(2.6);
    expect(getPrintDpiScale(25)).toBe(2.6);
    expect(getPrintDpiScale(26)).toBe(2.2);
    expect(getPrintDpiScale(60)).toBe(2.2);
    expect(getPrintDpiScale(120)).toBe(1.8);
  });

  it("uses lossless PNG up to 15 pages and 94% JPEG above 15 pages", () => {
    expect(getPrintImageFormat(5)).toEqual({ mime: "image/png" });
    expect(getPrintImageFormat(15)).toEqual({ mime: "image/png" });
    expect(getPrintImageFormat(16)).toEqual({ mime: "image/jpeg", quality: 0.94 });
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
});
