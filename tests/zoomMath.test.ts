import { describe, expect, it } from "vitest";
import {
  MAX_ZOOM_SCALE,
  MIN_ZOOM_SCALE,
  clampZoomScale,
  computeAnchoredScroll,
  computePinchZoomScale,
  computeStepZoomScale,
  computeWheelZoomScale,
} from "../src/lib/zoomMath";

describe("zoomMath", () => {
  it("clamps zoom scale cleanly to bounds", () => {
    expect(clampZoomScale(0.1)).toBe(MIN_ZOOM_SCALE);
    expect(clampZoomScale(9.5)).toBe(MAX_ZOOM_SCALE);
    expect(clampZoomScale(1.23456)).toBe(1.235);
    expect(clampZoomScale(Number.NaN)).toBe(MIN_ZOOM_SCALE);
  });

  it("computes smooth wheel/trackpad pinch zoom and clamps delta spikes", () => {
    const zoomedIn = computeWheelZoomScale(1.0, -20);
    const zoomedOut = computeWheelZoomScale(1.0, 20);
    expect(zoomedIn).toBeGreaterThan(1.0);
    expect(zoomedOut).toBeLessThan(1.0);

    // Massive deltaY spikes stay bounded
    const hugeSpike = computeWheelZoomScale(1.0, -5000);
    const sixtyDelta = computeWheelZoomScale(1.0, -60);
    expect(hugeSpike).toBe(sixtyDelta);
    expect(computeWheelZoomScale(1.0, 0)).toBe(1.0);
  });

  it("computes two-finger pinch zoom proportionally and guards invalid distances", () => {
    expect(computePinchZoomScale(1.0, 100, 200)).toBe(2.0);
    expect(computePinchZoomScale(2.0, 200, 100)).toBe(1.0);
    expect(computePinchZoomScale(1.5, 0, 150)).toBe(1.5);
    expect(computePinchZoomScale(3.0, 100, 300)).toBe(MAX_ZOOM_SCALE);
  });

  it("steps zoom relative to effective Fit Width scale instead of shrinking", () => {
    // Suppose Fit Width on a wide screen renders at 1.45x; zooming in must go ABOVE 1.45x!
    expect(computeStepZoomScale(1.45, "in", 0.2)).toBe(1.65);
    expect(computeStepZoomScale(1.45, "out", 0.2)).toBe(1.25);
    expect(computeStepZoomScale(4.0, "in", 0.2)).toBe(4.0);
    expect(computeStepZoomScale(0.4, "out", 0.2)).toBe(0.4);
  });

  it("anchors scroll offsets around the cursor or pinch midpoint", () => {
    const res = computeAnchoredScroll({
      scrollLeft: 100,
      scrollTop: 400,
      focalX: 250,
      focalY: 300,
      oldScale: 1,
      newScale: 2,
    });
    // Point at content (350, 700) moves to (700, 1400); minus focal (250, 300) => (450, 1100)
    expect(res).toEqual({ scrollLeft: 450, scrollTop: 1100 });
  });
});
