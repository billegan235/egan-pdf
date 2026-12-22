import { describe, expect, it } from "vitest";
import {
  classifyLinkDestination,
  computeTextItemSlicePdfRect,
  extractPlainTextUrls,
  rectsOverlapSignificantly,
  resolvePdfRectToNormalizedBox,
} from "../src/lib/pdfLinks";

describe("classifyLinkDestination", () => {
  it("allows standard https, http, www, mailto, and tel URLs", () => {
    expect(classifyLinkDestination("https://www.equifax.com/personal")).toEqual({
      allowed: true,
      normalizedUrl: "https://www.equifax.com/personal",
      suspicious: false,
    });
    expect(classifyLinkDestination("http://example.com/status").allowed).toBe(true);
    expect(classifyLinkDestination("www.experian.com/report")).toEqual({
      allowed: true,
      normalizedUrl: "https://www.experian.com/report",
      suspicious: false,
    });
    expect(classifyLinkDestination("mailto:support@billegan.com").allowed).toBe(true);
    expect(classifyLinkDestination("tel:+13125550100").allowed).toBe(true);
  });

  it("blocks dangerous URI schemes", () => {
    for (const url of [
      "javascript:alert(1)",
      "file:///C:/Windows/System32/cmd.exe",
      "vbscript:msgbox(1)",
      "data:text/html,<script>alert(1)</script>",
      "smb://evil/share",
    ]) {
      const res = classifyLinkDestination(url);
      expect(res.allowed).toBe(false);
      expect(res.suspicious).toBe(true);
      expect(res.reason).toMatch(/Blocked unsafe link scheme/i);
    }
  });

  it("flags installers, raw IPs, and URL shorteners as suspicious while allowing confirmation", () => {
    const exe = classifyLinkDestination("https://cdn.example.com/update.exe");
    expect(exe.allowed).toBe(true);
    expect(exe.suspicious).toBe(true);

    const ip = classifyLinkDestination("https://192.168.1.50/login");
    expect(ip.allowed).toBe(true);
    expect(ip.suspicious).toBe(true);

    const short = classifyLinkDestination("https://bit.ly/3abc123");
    expect(short.allowed).toBe(true);
    expect(short.suspicious).toBe(true);
  });
});

describe("extractPlainTextUrls", () => {
  it("extracts URLs cleanly and trims trailing sentence punctuation", () => {
    const found = extractPlainTextUrls(
      "Visit https://www.creditvendor.com/verify. Or see (www.transunion.com/dispute)!"
    );
    expect(found.map((f) => f.raw)).toEqual([
      "https://www.creditvendor.com/verify",
      "www.transunion.com/dispute",
    ]);
  });

  it("preserves balanced parentheses inside URLs", () => {
    const found = extractPlainTextUrls("Doc: https://en.wikipedia.org/wiki/Credit_(finance).");
    expect(found.map((f) => f.raw)).toEqual([
      "https://en.wikipedia.org/wiki/Credit_(finance)",
    ]);
  });
});

describe("resolvePdfRectToNormalizedBox & overlap helpers", () => {
  it("converts PDF rects to clamped normalized viewport boxes", () => {
    const box = resolvePdfRectToNormalizedBox([61.2, 692, 306, 712], {
      width: 612,
      height: 792,
      convertToViewportRectangle: ([x1, y1, x2, y2]) => [x1, 792 - y2, x2, 792 - y1],
    });
    expect(box).not.toBeNull();
    expect(box!.x).toBeCloseTo(0.1, 4);
    expect(box!.width).toBeCloseTo(0.4, 4);
    expect(box!.y).toBeCloseTo(80 / 792, 4);
  });

  it("returns null for tiny or invalid rects", () => {
    expect(
      resolvePdfRectToNormalizedBox([10, 10, 10.5, 10.5], {
        width: 612,
        height: 792,
        convertToViewportRectangle: (r) => r,
      })
    ).toBeNull();
  });

  it("detects significant overlap between annotation and auto-detected URL boxes", () => {
    expect(
      rectsOverlapSignificantly(
        { x: 0.1, y: 0.2, width: 0.3, height: 0.03 },
        { x: 0.12, y: 0.2, width: 0.25, height: 0.03 }
      )
    ).toBe(true);
    expect(
      rectsOverlapSignificantly(
        { x: 0.1, y: 0.2, width: 0.1, height: 0.02 },
        { x: 0.6, y: 0.2, width: 0.1, height: 0.02 }
      )
    ).toBe(false);
  });

  it("computes a sliced PDF rect for URLs embedded inside longer text runs", () => {
    const rect = computeTextItemSlicePdfRect([12, 0, 0, 12, 72, 500], 200, 12, 40, 20, 40);
    expect(rect).not.toBeNull();
    expect(rect![0]).toBeCloseTo(172, 1);
    expect(rect![2]).toBeCloseTo(272, 1);
  });
});
