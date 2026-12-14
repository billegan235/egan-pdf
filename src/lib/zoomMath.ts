export const MIN_ZOOM_SCALE = 0.4;
export const MAX_ZOOM_SCALE = 4.0;
export const DEFAULT_ZOOM_STEP = 0.2;

/** Clamps a zoom scale factor to [min, max] and rounds to 3 decimals. */
export function clampZoomScale(
  scale: number,
  min = MIN_ZOOM_SCALE,
  max = MAX_ZOOM_SCALE
): number {
  if (!Number.isFinite(scale) || scale <= 0) return min;
  return Number(Math.max(min, Math.min(max, scale)).toFixed(3));
}

/** Computes the next zoom scale from a trackpad pinch / Ctrl+wheel deltaY event. */
export function computeWheelZoomScale(
  currentScale: number,
  deltaY: number,
  min = MIN_ZOOM_SCALE,
  max = MAX_ZOOM_SCALE
): number {
  const safeCurrent = clampZoomScale(currentScale, min, max);
  if (!Number.isFinite(deltaY) || deltaY === 0) return safeCurrent;
  const clampedDeltaY = Math.max(-60, Math.min(60, deltaY));
  const next = safeCurrent * Math.exp(-clampedDeltaY * 0.0065);
  return clampZoomScale(next, min, max);
}

/** Computes a continuous zoom scale from two-finger touch pinch distance changes. */
export function computePinchZoomScale(
  startScale: number,
  startDistance: number,
  currentDistance: number,
  min = MIN_ZOOM_SCALE,
  max = MAX_ZOOM_SCALE
): number {
  const safeStart = clampZoomScale(startScale, min, max);
  if (!Number.isFinite(startDistance) || startDistance <= 0 || !Number.isFinite(currentDistance) || currentDistance <= 0) {
    return safeStart;
  }
  return clampZoomScale(safeStart * (currentDistance / startDistance), min, max);
}

/** Computes a button-stepped zoom scale from the currently visible effective scale. */
export function computeStepZoomScale(
  effectiveScale: number,
  direction: "in" | "out",
  step = DEFAULT_ZOOM_STEP,
  min = MIN_ZOOM_SCALE,
  max = MAX_ZOOM_SCALE
): number {
  const base = clampZoomScale(effectiveScale, min, max);
  const delta = direction === "in" ? step : -step;
  return clampZoomScale(Number((base + delta).toFixed(2)), min, max);
}

/** Computes updated scrollLeft / scrollTop so the focal point under cursor/fingers stays anchored. */
export function computeAnchoredScroll(params: {
  scrollLeft: number;
  scrollTop: number;
  focalX: number;
  focalY: number;
  oldScale: number;
  newScale: number;
}): { scrollLeft: number; scrollTop: number } {
  const { scrollLeft, scrollTop, focalX, focalY, oldScale, newScale } = params;
  if (!Number.isFinite(oldScale) || oldScale <= 0 || !Number.isFinite(newScale) || newScale <= 0) {
    return {
      scrollLeft: Math.max(0, Math.round(scrollLeft)),
      scrollTop: Math.max(0, Math.round(scrollTop)),
    };
  }
  const ratio = newScale / oldScale;
  return {
    scrollLeft: Math.max(0, Math.round((scrollLeft + focalX) * ratio - focalX)),
    scrollTop: Math.max(0, Math.round((scrollTop + focalY) * ratio - focalY)),
  };
}
