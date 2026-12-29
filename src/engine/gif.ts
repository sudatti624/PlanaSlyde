/** Writes GIF pictures. 256 colors are chosen anew for every frame. */

const text = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const short = (n: number) => [n & 0xff, (n >> 8) & 0xff];

/** Endless repetition. */
export const gifHeader = (width: number, height: number) =>
  Uint8Array.from([...text("GIF89a"), ...short(width), ...short(height), 0x70, 0, 0, 0x21, 0xff, 11, ...text("NETSCAPE2.0"), 3, 1, 0, 0, 0]);
export const GIF_END = Uint8Array.of(0x3b);

/** Colors are counted with 5 bits for each part. */
const keyOf = (r: number, g: number, b: number) => ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);

interface Box { keys: number[]; count: number; axis: 0 | 1 | 2; range: number }

/** Divides the colors again and again, where they differ the most and are used the most. */
function palette(pixels: Uint8ClampedArray): { colors: number[][]; index: Uint8Array } {
  const counts = new Uint32Array(32768);
  const sums = [new Float64Array(32768), new Float64Array(32768), new Float64Array(32768)] as const;
  for (let i = 0; i < pixels.length; i += 4) {
    const [r, g, b] = [pixels[i] ?? 0, pixels[i + 1] ?? 0, pixels[i + 2] ?? 0];
    const k = keyOf(r, g, b);
    counts[k] = (counts[k] ?? 0) + 1;
    sums[0][k] = (sums[0][k] ?? 0) + r;
    sums[1][k] = (sums[1][k] ?? 0) + g;
    sums[2][k] = (sums[2][k] ?? 0) + b;
  }
  const part = (k: number, axis: number) => (k >> (10 - axis * 5)) & 31;
  const box = (keys: number[]): Box => {
    let best: Pick<Box, "axis" | "range"> = { axis: 0, range: -1 };
    for (const axis of [0, 1, 2] as const) {
      let [low, high] = [31, 0];
      for (const k of keys) {
        low = Math.min(low, part(k, axis));
        high = Math.max(high, part(k, axis));
      }
      if (high - low > best.range) best = { axis, range: high - low };
    }
    return { keys, ...best, count: keys.reduce((n, k) => n + (counts[k] ?? 0), 0) };
  };
  const all: number[] = [];
  counts.forEach((n, k) => n > 0 && all.push(k));
  const boxes = [box(all)];
  while (boxes.length < 256) {
    let widest = -1;
    let weight = 0;
    boxes.forEach((b, i) => {
      const w = b.range * Math.sqrt(b.count);
      if (b.range > 0 && w > weight) [widest, weight] = [i, w];
    });
    const chosen = boxes[widest];
    if (!chosen) break;
    const { axis } = chosen;
    const keys = chosen.keys.sort((x, y) => part(x, axis) - part(y, axis));
    let half = 0;
    let at = 0;
    while (at < keys.length - 1 && half < chosen.count / 2) half += counts[keys[at++] ?? 0] ?? 0;
    // Colors that are the same on this axis stay together.
    const cut = Math.max(1, at);
    boxes.splice(widest, 1, box(keys.slice(0, cut)), box(keys.slice(cut)));
  }
  const index = new Uint8Array(32768);
  const colors = boxes.map(({ keys, count }, i) => {
    for (const k of keys) index[k] = i;
    return sums.map((s) => Math.round(keys.reduce((n, k) => n + (s[k] ?? 0), 0) / Math.max(1, count)));
  });
  return { colors, index };
}

/** LZW with codes of growing length, as GIF wants it. */
function compress(values: Uint8Array): number[] {
  const out: number[] = [8];
  let block: number[] = [];
  let bits = 0;
  let filled = 0;
  let size = 9;
  let next = 258;
  // Prefix and value together lead to a code.
  const known = new Int16Array(4096 * 256);
  const put = (code: number) => {
    bits |= code << filled;
    filled += size;
    while (filled >= 8) {
      block.push(bits & 0xff);
      bits >>>= 8;
      filled -= 8;
      if (block.length === 255) flush();
    }
  };
  const flush = () => {
    if (block.length > 0) {
      out.push(block.length);
      for (const b of block) out.push(b);
    }
    block = [];
  };
  put(256);
  let prefix = values[0] ?? 0;
  for (let i = 1; i < values.length; i++) {
    const value = values[i] ?? 0;
    const key = prefix * 256 + value;
    const code = known[key] ?? 0;
    if (code > 0) {
      prefix = code;
      continue;
    }
    put(prefix);
    if (next < 4096) {
      if (next === 1 << size) size++;
      known[key] = next++;
    } else {
      put(256);
      known.fill(0);
      size = 9;
      next = 258;
    }
    prefix = value;
  }
  put(prefix);
  if (next === 1 << size && size < 12) size++;
  put(257);
  if (filled > 0) block.push(bits & 0xff);
  flush();
  out.push(0);
  return out;
}

/** `delay` in hundredths of a second. The pixels are RGBA, without transparency. */
export function gifFrame(pixels: Uint8ClampedArray, width: number, height: number, delay: number): Uint8Array {
  const { colors, index } = palette(pixels);
  const values = new Uint8Array(width * height);
  for (let i = 0; i < values.length; i++) values[i] = index[keyOf(pixels[i * 4] ?? 0, pixels[i * 4 + 1] ?? 0, pixels[i * 4 + 2] ?? 0)] ?? 0;
  const table = Array.from({ length: 256 }, (_, i) => colors[i] ?? [0, 0, 0]).flat();
  return Uint8Array.from([0x21, 0xf9, 4, 0, ...short(delay), 0, 0, 0x2c, 0, 0, 0, 0, ...short(width), ...short(height), 0x87, ...table].concat(compress(values)));
}
