export interface BlankDetectionResult {
  isBlank: boolean;
  inkRatio: number;
}

export interface ScanEnhanceOptions {
  whitenBackground: boolean;
  sharpenContrast: boolean;
  grayscale: boolean;
}

/**
 * Inspects the inner 85% of a rendered page image to detect blank/duplex-back scanner pages
 * while ignoring dark scanner edge shadows or hole punches along borders.
 */
export function isBlankImageData(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  thresholdRatio = 0.0045
): BlankDetectionResult {
  if (width <= 0 || height <= 0 || rgba.length < width * height * 4) {
    return { isBlank: true, inkRatio: 0 };
  }

  const xStart = Math.floor(width * 0.075);
  const xEnd = Math.ceil(width * 0.925);
  const yStart = Math.floor(height * 0.075);
  const yEnd = Math.ceil(height * 0.925);

  let sampled = 0;
  let darkPixels = 0;

  for (let y = yStart; y < yEnd; y += 2) {
    const rowOffset = y * width * 4;
    for (let x = xStart; x < xEnd; x += 2) {
      const idx = rowOffset + x * 4;
      const a = rgba[idx + 3];
      if (a < 20) continue;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      sampled += 1;
      if (lum < 175) {
        darkPixels += 1;
      }
    }
  }

  if (sampled === 0) {
    return { isBlank: true, inkRatio: 0 };
  }

  const inkRatio = darkPixels / sampled;
  return {
    isBlank: inkRatio < thresholdRatio,
    inkRatio,
  };
}

/**
 * Cleans up scanner gray backgrounds, deepens ink contrast, and optionally converts to crisp grayscale.
 */
export function enhanceScanImageData(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  options: ScanEnhanceOptions
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba.length);
  const total = width * height * 4;

  for (let i = 0; i < total; i += 4) {
    let r = rgba[i];
    let g = rgba[i + 1];
    let b = rgba[i + 2];
    const a = rgba[i + 3];

    const lum = 0.299 * r + 0.587 * g + 0.114 * b;

    if (options.whitenBackground && lum > 188) {
      if (lum >= 212) {
        r = 255;
        g = 255;
        b = 255;
      } else {
        const t = (lum - 188) / (212 - 188);
        r = Math.min(255, Math.round(r + (255 - r) * t));
        g = Math.min(255, Math.round(g + (255 - g) * t));
        b = Math.min(255, Math.round(b + (255 - b) * t));
      }
    }

    if (options.sharpenContrast) {
      const currLum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (currLum < 168) {
        const scale = Math.max(0.18, currLum / 168);
        const target = currLum * Math.pow(scale, 0.45);
        const factor = currLum > 0 ? target / currLum : 0;
        r = Math.max(0, Math.round(r * factor));
        g = Math.max(0, Math.round(g * factor));
        b = Math.max(0, Math.round(b * factor));
      }
    }

    if (options.grayscale) {
      const gray = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
      r = gray;
      g = gray;
      b = gray;
    }

    out[i] = r;
    out[i + 1] = g;
    out[i + 2] = b;
    out[i + 3] = a;
  }

  return out;
}
