import { describe, expect, it } from "vitest";
import { enhanceScanImageData, isBlankImageData } from "../src/lib/imageOps";

function makeSolidRgba(width: number, height: number, r: number, g: number, b: number): Uint8ClampedArray {
  const arr = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < arr.length; i += 4) {
    arr[i] = r;
    arr[i + 1] = g;
    arr[i + 2] = b;
    arr[i + 3] = 255;
  }
  return arr;
}

describe("imageOps", () => {
  it("flags blank white/off-white scanner backs and ignores dark edge borders", () => {
    const width = 100;
    const height = 100;
    const buf = makeSolidRgba(width, height, 245, 245, 245);

    // Put dark scanner shadow along left border (outside inner 85% box)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < 4; x++) {
        const idx = (y * width + x) * 4;
        buf[idx] = 20;
        buf[idx + 1] = 20;
        buf[idx + 2] = 20;
      }
    }

    const res = isBlankImageData(buf, width, height);
    expect(res.isBlank).toBe(true);
    expect(res.inkRatio).toBe(0);
  });

  it("detects pages with meaningful ink in the center", () => {
    const width = 100;
    const height = 100;
    const buf = makeSolidRgba(width, height, 255, 255, 255);

    // Draw dark text block in center (30..60)
    for (let y = 30; y < 60; y++) {
      for (let x = 30; x < 60; x++) {
        const idx = (y * width + x) * 4;
        buf[idx] = 25;
        buf[idx + 1] = 25;
        buf[idx + 2] = 25;
      }
    }

    const res = isBlankImageData(buf, width, height);
    expect(res.isBlank).toBe(false);
    expect(res.inkRatio).toBeGreaterThan(0.05);
  });

  it("whitens gray scanner backgrounds, deepens ink, and converts to grayscale", () => {
    const buf = new Uint8ClampedArray([
      225, 222, 220, 255, // gray background -> should become pure white 255,255,255
      90, 95, 110, 255,   // dark text ink -> should deepen and become grayscale
    ]);

    const out = enhanceScanImageData(buf, 2, 1, {
      whitenBackground: true,
      sharpenContrast: true,
      grayscale: true,
    });

    expect(out[0]).toBe(255);
    expect(out[1]).toBe(255);
    expect(out[2]).toBe(255);

    // Ink pixel darkened and grayscaled (R === G === B)
    expect(out[4]).toBe(out[5]);
    expect(out[5]).toBe(out[6]);
    expect(out[4]).toBeLessThan(95);
  });
});
