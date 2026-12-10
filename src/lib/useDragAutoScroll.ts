import { useCallback, useEffect, useRef, useState } from "react";

interface UseDragAutoScrollOptions {
  /** Pixels from top/bottom inside the scroll container that start auto-scrolling */
  edgeZonePx?: number;
  /** Maximum scroll step per animation frame */
  maxStepPx?: number;
}

/**
 * Smoothly auto-scrolls a scrollable container when dragging an item near its top or
 * bottom edge — using a generous inner edge zone so macOS users never have to slam
 * their cursor into the screen bottom and trigger the Dock.
 */
export function useDragAutoScroll(
  containerRef: React.RefObject<HTMLDivElement | null>,
  options: UseDragAutoScrollOptions = {}
) {
  const edgeZonePx = options.edgeZonePx ?? 110;
  const maxStepPx = options.maxStepPx ?? 24;

  const velocityRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const [scrollEdge, setScrollEdge] = useState<"top" | "bottom" | null>(null);

  const stopAutoScroll = useCallback(() => {
    velocityRef.current = 0;
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setScrollEdge(null);
  }, []);

  const tick = useCallback(() => {
    const el = containerRef.current;
    const v = velocityRef.current;
    if (!el || v === 0) {
      rafRef.current = null;
      return;
    }
    el.scrollTop += v;
    rafRef.current = requestAnimationFrame(tick);
  }, [containerRef]);

  const handleContainerDragOver = useCallback(
    (e: React.DragEvent) => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const distFromTop = e.clientY - rect.top;
      const distFromBottom = rect.bottom - e.clientY;

      let nextVelocity = 0;
      let nextEdge: "top" | "bottom" | null = null;

      if (distFromTop >= 0 && distFromTop < edgeZonePx && el.scrollTop > 0) {
        const ratio = 1 - distFromTop / edgeZonePx;
        nextVelocity = -Math.max(4, Math.round(ratio * ratio * maxStepPx + 4));
        nextEdge = "top";
      } else if (
        distFromBottom >= 0 &&
        distFromBottom < edgeZonePx &&
        el.scrollTop + el.clientHeight < el.scrollHeight - 1
      ) {
        const ratio = 1 - distFromBottom / edgeZonePx;
        nextVelocity = Math.max(4, Math.round(ratio * ratio * maxStepPx + 4));
        nextEdge = "bottom";
      }

      velocityRef.current = nextVelocity;
      setScrollEdge((prev) => (prev === nextEdge ? prev : nextEdge));

      if (nextVelocity !== 0 && rafRef.current === null) {
        rafRef.current = requestAnimationFrame(tick);
      } else if (nextVelocity === 0 && rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    },
    [containerRef, edgeZonePx, maxStepPx, tick]
  );

  useEffect(() => {
    const onGlobalEnd = () => stopAutoScroll();
    window.addEventListener("dragend", onGlobalEnd);
    window.addEventListener("drop", onGlobalEnd);
    return () => {
      window.removeEventListener("dragend", onGlobalEnd);
      window.removeEventListener("drop", onGlobalEnd);
      stopAutoScroll();
    };
  }, [stopAutoScroll]);

  return {
    handleContainerDragOver,
    stopAutoScroll,
    scrollEdge,
  };
}
