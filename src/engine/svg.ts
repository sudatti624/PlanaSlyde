/** Recognizes SVG files. Drawing them is up to the browser, which runs no scripts inside of pictures. */

const START = 4096;

/** Whether the first element of the file is an SVG. */
export function isSvg(bytes: Uint8Array): boolean {
  let text = new TextDecoder().decode(bytes.subarray(0, START)).replace(/^\uFEFF/, "").trimStart();
  for (;;) {
    const skipped = /^(?:<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>[]*(?:\[[\s\S]*?\]\s*)?>)\s*/i.exec(text);
    if (!skipped) break;
    text = text.slice(skipped[0].length);
  }
  return /^<(?:[\w-]+:)?svg[\s>]/.test(text);
}

const UNITS: Record<string, number> = { "": 1, px: 1, pt: 4 / 3, pc: 16, in: 96, cm: 96 / 2.54, mm: 96 / 25.4 };

/** Size in pixels from the attributes of the root element. */
export function svgSize(width: string | null, height: string | null, viewBox: string | null): { width: number; height: number } {
  const length = (value: string | null) => {
    const m = /^([\d.]+(?:e[+-]?\d+)?)\s*([a-z]*)$/i.exec((value ?? "").trim());
    const pixels = m ? Number(m[1]) * (UNITS[m[2]?.toLowerCase() ?? ""] ?? NaN) : NaN;
    return pixels > 0 && Number.isFinite(pixels) ? pixels : null;
  };
  const box = (viewBox ?? "").trim().split(/[\s,]+/).map(Number);
  const [bw, bh] = box.length === 4 && (box[2] ?? 0) > 0 && (box[3] ?? 0) > 0 ? [box[2] as number, box[3] as number] : [null, null];
  const [w, h] = [length(width), length(height)];
  if (w !== null && h !== null) return { width: w, height: h };
  if (bw === null || bh === null) return { width: w ?? 300, height: h ?? 150 };
  if (w !== null) return { width: w, height: (w * bh) / bw };
  return h !== null ? { width: (h * bw) / bh, height: h } : { width: bw, height: bh };
}
