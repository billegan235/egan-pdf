import { describe, expect, it } from "vitest";
import {
  buildPastedImageAnnotation,
  buildPastedTextAnnotation,
  cloneAnnotationForPaste,
  getClipboardFingerprint,
  resolveExternalClipboardAction,
  shouldPasteInternalAnnotation,
} from "../src/lib/clipboardHelper";
import type { PageAnnotation } from "../src/types/pdf";

let counter = 0;
const deterministicId = (prefix = "ann") => `${prefix}_${++counter}`;

describe("clipboardHelper", () => {
  it("clones a box annotation with offset on the same page and clamps within page bounds", () => {
    const sig: PageAnnotation = {
      id: "ann_orig",
      kind: "signature",
      x: 0.4,
      y: 0.5,
      width: 0.2,
      height: 0.08,
      imageDataUrl: "data:image/png;base64,AAA",
    };

    const samePageCopy = cloneAnnotationForPaste(sig, true, deterministicId);
    expect(samePageCopy.id).not.toBe("ann_orig");
    expect(samePageCopy.x).toBeCloseTo(0.425, 4);
    expect(samePageCopy.y).toBeCloseTo(0.525, 4);
    expect(samePageCopy.imageDataUrl).toBe(sig.imageDataUrl);

    const otherPageCopy = cloneAnnotationForPaste(sig, false, deterministicId);
    expect(otherPageCopy.x).toBe(0.4);
    expect(otherPageCopy.y).toBe(0.5);

    const edgeStamp: PageAnnotation = {
      id: "ann_edge",
      kind: "stamp",
      x: 0.78,
      y: 0.89,
      width: 0.2,
      height: 0.1,
      imageDataUrl: "data:image/png;base64,BBB",
    };
    const clamped = cloneAnnotationForPaste(edgeStamp, true, deterministicId);
    expect(clamped.x + clamped.width).toBeLessThanOrEqual(1);
    expect(clamped.y + clamped.height).toBeLessThanOrEqual(1);
  });

  it("clones line annotations shifting both endpoints cleanly", () => {
    const line: PageAnnotation = {
      id: "ann_line",
      kind: "line",
      x: 0.1,
      y: 0.2,
      width: 0.3,
      height: 0.1,
      x2: 0.4,
      y2: 0.3,
      color: "#b91c1c",
      strokeWidth: 2,
    };
    const pasted = cloneAnnotationForPaste(line, true, deterministicId);
    expect(pasted.x).toBeCloseTo(0.125, 4);
    expect(pasted.y).toBeCloseTo(0.225, 4);
    expect(pasted.x2).toBeCloseTo(0.425, 4);
    expect(pasted.y2).toBeCloseTo(0.325, 4);
  });

  it("invalidates internal annotation paste when the external OS clipboard changes", () => {
    const ann: PageAnnotation = {
      id: "ann_sig",
      kind: "signature",
      x: 0.2,
      y: 0.2,
      width: 0.2,
      height: 0.1,
    };
    const entry = {
      annotation: ann,
      sourcePageId: "pg_1",
      osFingerprintAtCopy: getClipboardFingerprint({ text: "prior external text" }),
    };

    expect(shouldPasteInternalAnnotation(entry, { text: "prior external text" })).toBe(true);
    expect(shouldPasteInternalAnnotation(entry, { text: "copied from Chrome" })).toBe(false);
    expect(
      shouldPasteInternalAnnotation(entry, {
        text: "prior external text",
        imageDataUrl: "data:image/png;base64,XYZ",
      })
    ).toBe(false);
  });

  it("builds a text annotation from non-empty text and skips whitespace", () => {
    expect(buildPastedTextAnnotation("   \r\n  ", deterministicId)).toBeNull();
    const ann = buildPastedTextAnnotation("Loan #12345\r\nApproved", deterministicId);
    expect(ann).not.toBeNull();
    expect(ann?.kind).toBe("text");
    expect(ann?.text).toBe("Loan #12345\nApproved");
    expect(ann?.x).toBeGreaterThan(0);
    expect(ann?.y).toBe(0.14);
  });

  it("builds a properly proportioned image annotation from clipboard image", () => {
    const imgAnn = buildPastedImageAnnotation(
      "data:image/png;base64,iVBORw0KGgo=",
      800,
      400,
      612,
      792,
      deterministicId
    );
    expect(imgAnn).not.toBeNull();
    expect(imgAnn?.kind).toBe("signature");
    const boxRatio = (imgAnn!.width * 612) / (imgAnn!.height * 792);
    expect(boxRatio).toBeCloseTo(2.0, 2);
  });

  it("prefers external text over paired picture format and falls back to image when text is empty", () => {
    const textWins = resolveExternalClipboardAction(
      {
        text: "Closing Disclosure",
        imageDataUrl: "data:image/png;base64,RICH",
        imageWidth: 200,
        imageHeight: 50,
      },
      612,
      792,
      deterministicId
    );
    expect(textWins?.kind).toBe("text");

    const imageWins = resolveExternalClipboardAction(
      {
        text: "   ",
        imageDataUrl: "data:image/png;base64,SCREENSHOT",
        imageWidth: 400,
        imageHeight: 200,
      },
      612,
      792,
      deterministicId
    );
    expect(imageWins?.kind).toBe("image");
  });
});
