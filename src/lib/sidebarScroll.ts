/**
 * Pure scroll math helpers for keeping the left thumbnail rail and page grid
 * synced with the active page inside the viewer without ever calling scrollIntoView
 * (which can shift ancestor containers in Chromium/Electron).
 */

export interface ScrollItemBounds {
  containerScrollTop: number;
  containerHeight: number;
  containerScrollHeight: number;
  itemTopInContainer: number;
  itemHeight: number;
  padding?: number;
}

export function computeContainerScrollTopForItem({
  containerScrollTop,
  containerHeight,
  containerScrollHeight,
  itemTopInContainer,
  itemHeight,
  padding = 16,
}: ScrollItemBounds): number | null {
  if (
    !Number.isFinite(containerHeight) ||
    containerHeight <= 0 ||
    containerScrollHeight <= containerHeight
  ) {
    return null;
  }

  const maxScrollTop = Math.max(0, containerScrollHeight - containerHeight);
  const viewTop = containerScrollTop + padding;
  const viewBottom = containerScrollTop + containerHeight - padding;
  const itemBottom = itemTopInContainer + itemHeight;

  if (itemTopInContainer >= viewTop && itemBottom <= viewBottom) {
    return null;
  }

  const centered = itemTopInContainer - (containerHeight - itemHeight) / 2;
  const clamped = Math.max(0, Math.min(centered, maxScrollTop));
  return Math.round(clamped);
}

export function chooseSidebarScrollBehavior(
  distancePx: number,
  containerHeight: number,
  elapsedSinceLastMs: number
): ScrollBehavior {
  if (elapsedSinceLastMs < 220) return "auto";
  if (containerHeight > 0 && distancePx > containerHeight * 2) return "auto";
  return "smooth";
}
