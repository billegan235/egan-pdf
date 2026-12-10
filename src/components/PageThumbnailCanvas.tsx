import React, { useEffect, useRef, useState } from "react";
import { getEffectivePageSize } from "../lib/pdfEngine";
import { paintAnnotationsOnCanvas, renderBasePageToCanvas } from "../lib/pdfRender";
import type { PageRef, SourceAsset } from "../types/pdf";

interface PageThumbnailCanvasProps {
  page: PageRef;
  sources: Map<string, SourceAsset>;
  targetWidthPx?: number;
}

export const PageThumbnailCanvas: React.FC<PageThumbnailCanvasProps> = ({
  page,
  sources,
  targetWidthPx = 240,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isVisible, setIsVisible] = useState(false);

  const effective = getEffectivePageSize(page);
  const renderKey = `${page.sourceId}-${page.sourcePageIndex}-${page.baseRotation}-${page.rotationDelta}-${page.enhancedImageBytes?.byteLength ?? 0}-${page.annotations.length}-${targetWidthPx}`;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setIsVisible(true);
        }
      },
      { rootMargin: "250px 0px" }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    if (!isVisible) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;

    (async () => {
      try {
        await renderBasePageToCanvas(sources, page, canvas, targetWidthPx);
        if (cancelled) return;
        const ctx = canvas.getContext("2d");
        if (ctx && page.annotations.length > 0) {
          await paintAnnotationsOnCanvas(ctx, page.annotations, canvas.width, canvas.height);
        }
      } catch {
        // ignore stale render
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isVisible, renderKey, sources, page, targetWidthPx]);

  return (
    <div
      ref={containerRef}
      className="w-full bg-white rounded-md overflow-hidden shadow-md flex items-center justify-center"
      style={{ aspectRatio: `${effective.widthPt} / ${effective.heightPt}` }}
    >
      <canvas ref={canvasRef} className="w-full h-full object-contain block pointer-events-none" />
    </div>
  );
};
