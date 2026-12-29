/**
 * Writes drawings as PDF commands, so that they stay sharp at any size. It takes the
 * same calls as a 2D canvas, and the code that draws objects works for both.
 */

/** The part of a 2D canvas that drawing objects needs. */
export interface Painter {
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  globalAlpha: number;
  lineWidth: number;
  lineJoin: CanvasLineJoin;
  lineCap: CanvasLineCap;
  font: string;
  letterSpacing: string;
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  rotate(angle: number): void;
  beginPath(): void;
  closePath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  bezierCurveTo(ax: number, ay: number, bx: number, by: number, x: number, y: number): void;
  rect(x: number, y: number, w: number, h: number): void;
  roundRect(x: number, y: number, w: number, h: number, radii: number | number[]): void;
  arc(x: number, y: number, r: number, start: number, end: number, back?: boolean): void;
  ellipse(x: number, y: number, rx: number, ry: number, turn: number, start: number, end: number, back?: boolean): void;
  fill(rule?: CanvasFillRule): void;
  stroke(): void;
  clip(rule?: CanvasFillRule): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  fillText(text: string, x: number, y: number): void;
  strokeText(text: string, x: number, y: number): void;
  createLinearGradient(x0: number, y0: number, x1: number, y1: number): CanvasGradient;
}

/** An outline in units of its font, upwards, with the start of its baseline in pixels to the right. */
export interface Glyph { path: string; x: number; y: number; scale: number; /** Leaning, as a part of the height. */ slant: number; /** Added to the thickness, in pixels. */ bold: number }
export type LettersOf = (text: string, font: string, letterSpacing: number) => readonly Glyph[] | null;

/** The page cannot show these letters as outlines. */
export class NoOutlineError extends Error {
  override name = "NoOutlineError";
}

/** `alpha` holds one byte per pixel. */
export interface PdfPicture { width: number; height: number; jpeg: Uint8Array; alpha: Uint8Array | null }
export interface PdfGroup { content: string; box: readonly [number, number, number, number] }

class Gradient implements CanvasGradient {
  readonly stops: { offset: number; color: string }[] = [];
  constructor(readonly line: readonly [number, number, number, number]) {}
  addColorStop(offset: number, color: string): void {
    this.stops.push({ offset, color });
  }
}

const round = (v: number, digits: number) => {
  const text = v.toFixed(digits).replace(/\.?0+$/, "");
  return text === "-0" || text === "" ? "0" : text;
};
export const num = (v: number) => round(v, 3);
const fine = (v: number) => round(v, 6);
const JOIN = { miter: 0, round: 1, bevel: 2 } as const;
const CAP = { butt: 0, round: 1, square: 2 } as const;

function rgb(color: string): string {
  const value = /^#([0-9a-f]{6})$/i.exec(color)?.[1];
  if (!value) throw new Error(`Not a color: ${color}`);
  return [0, 2, 4].map((i) => num(parseInt(value.slice(i, i + 2), 16) / 255)).join(" ");
}

const INITIAL = {
  fillStyle: "#000000" as Painter["fillStyle"], strokeStyle: "#000000" as Painter["strokeStyle"], globalAlpha: 1, lineWidth: 1,
  lineJoin: "miter" as CanvasLineJoin, lineCap: "butt" as CanvasLineCap, font: "", letterSpacing: "0px",
};

export class PdfCanvas implements Painter {
  fillStyle = INITIAL.fillStyle;
  strokeStyle = INITIAL.strokeStyle;
  globalAlpha = INITIAL.globalAlpha;
  lineWidth = INITIAL.lineWidth;
  lineJoin = INITIAL.lineJoin;
  lineCap = INITIAL.lineCap;
  font = INITIAL.font;
  letterSpacing = INITIAL.letterSpacing;

  readonly alphas = new Set<number>();
  readonly shadings: string[] = [];
  readonly pictures: PdfPicture[] = [];
  readonly groups: PdfGroup[] = [];
  private commands: string[] = [];
  private path: string[] = [];
  private point: { x: number; y: number } | null = null;
  private readonly saved: (typeof INITIAL)[] = [];

  constructor(private readonly letters: LettersOf) {}

  get content(): string {
    return this.commands.join("\n");
  }

  /** What `draw` adds, without adding it yet. Null when some letters have no outlines. */
  record(draw: () => void): string | null {
    const [commands, saved] = [this.commands, this.saved.length];
    const counts = [this.shadings, this.pictures, this.groups].map((list) => [list, list.length] as const);
    this.commands = [];
    this.save();
    this.commands.pop();
    try {
      draw();
      return this.content;
    } catch (e) {
      if (!(e instanceof NoOutlineError)) throw e;
      for (const [list, length] of counts) list.length = length;
      return null;
    } finally {
      this.commands = commands;
      const state = this.saved[saved];
      if (state) Object.assign(this, state);
      this.saved.length = saved;
    }
  }

  add(recorded: string): void {
    this.commands.push(recorded);
  }

  /** Draws the parts first and makes them translucent together. `margin` is around a box from 0, 0. */
  group(alpha: number, width: number, height: number, margin: number, draw: () => void): void {
    if (alpha >= 1) return draw();
    const commands = this.commands;
    this.commands = [];
    draw();
    this.groups.push({ content: this.content, box: [-margin, -margin, width + margin, height + margin] });
    this.commands = commands;
    this.commands.push(`q ${this.alpha(alpha)} /G${this.groups.length - 1} Do Q`);
  }

  picture(picture: PdfPicture, x: number, y: number, w: number, h: number): void {
    this.pictures.push(picture);
    this.commands.push(`q ${this.alpha(this.globalAlpha)} ${num(w)} 0 0 ${num(-h)} ${num(x)} ${num(y + h)} cm /P${this.pictures.length - 1} Do Q`);
  }

  save(): void {
    const { fillStyle, strokeStyle, globalAlpha, lineWidth, lineJoin, lineCap, font, letterSpacing } = this;
    this.saved.push({ fillStyle, strokeStyle, globalAlpha, lineWidth, lineJoin, lineCap, font, letterSpacing });
    this.commands.push("q");
  }

  restore(): void {
    const state = this.saved.pop();
    if (!state) return;
    Object.assign(this, state);
    this.commands.push("Q");
  }

  translate(x: number, y: number): void {
    this.commands.push(`1 0 0 1 ${num(x)} ${num(y)} cm`);
  }

  rotate(angle: number): void {
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    if (angle !== 0) this.commands.push(`${fine(cos)} ${fine(sin)} ${fine(-sin)} ${fine(cos)} 0 0 cm`);
  }

  beginPath(): void {
    this.path = [];
    this.point = null;
  }

  closePath(): void {
    if (this.point) this.path.push("h");
  }

  moveTo(x: number, y: number): void {
    this.path.push(`${num(x)} ${num(y)} m`);
    this.point = { x, y };
  }

  lineTo(x: number, y: number): void {
    if (!this.point) return this.moveTo(x, y);
    this.path.push(`${num(x)} ${num(y)} l`);
    this.point = { x, y };
  }

  bezierCurveTo(ax: number, ay: number, bx: number, by: number, x: number, y: number): void {
    if (!this.point) this.moveTo(ax, ay);
    this.path.push(`${[ax, ay, bx, by, x, y].map(num).join(" ")} c`);
    this.point = { x, y };
  }

  rect(x: number, y: number, w: number, h: number): void {
    this.path.push(`${num(x)} ${num(y)} ${num(w)} ${num(h)} re`);
    this.point = { x, y };
  }

  roundRect(x: number, y: number, w: number, h: number, radii: number | number[]): void {
    const [a = 0, b = a, c = a, d = b] = typeof radii === "number" ? [radii] : radii;
    const ratio = (length: number, sum: number) => (sum > length ? length / sum : 1);
    const k = Math.min(ratio(w, a + b), ratio(h, b + c), ratio(w, c + d), ratio(h, d + a));
    const [tl, tr, br, bl] = [a * k, b * k, c * k, d * k];
    this.moveTo(x + tl, y);
    this.lineTo(x + w - tr, y);
    if (tr > 0) this.arc(x + w - tr, y + tr, tr, -Math.PI / 2, 0);
    this.lineTo(x + w, y + h - br);
    if (br > 0) this.arc(x + w - br, y + h - br, br, 0, Math.PI / 2);
    this.lineTo(x + bl, y + h);
    if (bl > 0) this.arc(x + bl, y + h - bl, bl, Math.PI / 2, Math.PI);
    this.lineTo(x, y + tl);
    if (tl > 0) this.arc(x + tl, y + tl, tl, Math.PI, Math.PI * 1.5);
    this.closePath();
  }

  arc(x: number, y: number, r: number, start: number, end: number, back = false): void {
    this.ellipse(x, y, r, r, 0, start, end, back);
  }

  ellipse(x: number, y: number, rx: number, ry: number, turn: number, start: number, end: number, back = false): void {
    const full = Math.PI * 2;
    let sweep = back ? start - end : end - start;
    sweep = sweep >= full ? full : ((sweep % full) + full) % full;
    if (back) sweep = -sweep;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const at = (u: number, v: number): [number, number] => [x + u * rx * cos - v * ry * sin, y + u * rx * sin + v * ry * cos];
    this.lineTo(...at(Math.cos(start), Math.sin(start)));
    const pieces = Math.ceil(Math.abs(sweep) / (Math.PI / 2) - 1e-9);
    const step = sweep / (pieces || 1);
    const k = (4 / 3) * Math.tan(step / 4);
    for (let i = 0; i < pieces; i++) {
      const [a, b] = [start + i * step, start + (i + 1) * step];
      const [ca, sa, cb, sb] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)];
      this.bezierCurveTo(...at(ca - k * sa, sa + k * ca), ...at(cb + k * sb, sb - k * cb), ...at(cb, sb));
    }
  }

  fill(rule: CanvasFillRule = "nonzero"): void {
    if (this.path.length === 0) return;
    const [path, star] = [this.path.join("\n"), rule === "evenodd" ? "*" : ""];
    if (this.fillStyle instanceof Gradient) this.commands.push(`q ${this.alpha(this.globalAlpha)}\n${path}\nW${star} n /S${this.shading(this.fillStyle)} sh Q`);
    else this.commands.push(`${this.alpha(this.globalAlpha)} ${this.color(this.fillStyle)} rg\n${path}\nf${star}`);
  }

  stroke(): void {
    if (this.path.length === 0) return;
    this.commands.push(`${this.alpha(this.globalAlpha)} ${this.color(this.strokeStyle)} RG ${this.pen(this.lineWidth)}\n${this.path.join("\n")}\nS`);
  }

  clip(rule: CanvasFillRule = "nonzero"): void {
    this.commands.push(`${this.path.join("\n")}\nW${rule === "evenodd" ? "*" : ""} n`);
  }

  fillRect(x: number, y: number, w: number, h: number): void {
    const { path, point } = this;
    this.beginPath();
    this.rect(x, y, w, h);
    this.fill();
    Object.assign(this, { path, point });
  }

  fillText(text: string, x: number, y: number): void {
    const color = this.color(this.fillStyle);
    this.outline(text, x, y, `${color} rg ${color} RG`, ({ bold, scale }) => (bold > 0 ? [this.pen(bold / scale), "B"] : ["", "f"]));
  }

  strokeText(text: string, x: number, y: number): void {
    this.outline(text, x, y, `${this.color(this.strokeStyle)} RG`, ({ bold, scale }) => [this.pen((this.lineWidth + bold) / scale), "S"]);
  }

  createLinearGradient(x0: number, y0: number, x1: number, y1: number): CanvasGradient {
    return new Gradient([x0, y0, x1, y1]);
  }

  private outline(text: string, x: number, y: number, colors: string, paint: (g: Glyph) => [pen: string, command: string]): void {
    const glyphs = this.letters(text, this.font, parseFloat(this.letterSpacing) || 0);
    if (!glyphs) throw new NoOutlineError(text);
    this.commands.push(`${this.alpha(this.globalAlpha)} ${colors}`);
    for (const g of glyphs) {
      if (g.path === "") continue;
      const [pen, command] = paint(g);
      this.commands.push(`q ${fine(g.scale)} 0 ${fine(g.scale * g.slant)} ${fine(-g.scale)} ${num(x + g.x)} ${num(y + g.y)} cm ${pen}\n${g.path}\n${command} Q`);
    }
  }

  private color(style: Painter["fillStyle"]): string {
    if (typeof style !== "string") throw new Error("Only areas can have a gradient");
    return rgb(style);
  }

  private pen(width: number): string {
    return `${num(width)} w ${JOIN[this.lineJoin]} j ${CAP[this.lineCap]} J`;
  }

  private alpha(value: number): string {
    const step = Math.round(Math.min(1, Math.max(0, value)) * 1000);
    this.alphas.add(step);
    return `/A${step} gs`;
  }

  private shading({ line, stops }: Gradient): number {
    const sorted = [...stops].sort((a, b) => a.offset - b.offset);
    const [first, last] = [sorted[0], sorted.at(-1)];
    if (!first || !last) throw new Error("A gradient needs colors");
    const all = [{ ...first, offset: 0 }, ...sorted, { ...last, offset: 1 }];
    // Two colors at the same place make a hard edge: there is nothing to blend in between.
    const pieces = all.slice(1).flatMap((to, i) => {
      const from = all[i];
      return from && to.offset > from.offset ? [{ from, to }] : [];
    });
    const blend = pieces.map(({ from, to }) => `<</FunctionType 2/Domain[0 1]/C0[${rgb(from.color)}]/C1[${rgb(to.color)}]/N 1>>`);
    const bounds = pieces.slice(1).map((p) => fine(p.from.offset)).join(" ");
    this.shadings.push(`<</ShadingType 2/ColorSpace/DeviceRGB/Coords[${line.map(num).join(" ")}]/Extend[true true]/Function<</FunctionType 3/Domain[0 1]/Functions[${blend.join("")}]/Bounds[${bounds}]/Encode[${pieces.map(() => "0 1").join(" ")}]>>>>`);
    return this.shadings.length - 1;
  }
}
