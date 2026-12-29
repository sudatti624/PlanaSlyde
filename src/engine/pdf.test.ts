import { expect, it } from "vitest";
import { inflateSync } from "node:zlib";
import { concat, PdfWriter } from "./pdf";
import { NoOutlineError, PdfCanvas, type Glyph } from "./pdfCanvas";

const text = (bytes: Uint8Array) => String.fromCharCode(...bytes);
const glyph: Glyph = { path: "0 0 m\n500 0 l\n0 700 l\nh", x: 0, y: 0, scale: 0.08, slant: 0, bold: 0 };
const letters = (t: string) => (t.includes("?") ? null : [...t].map((_, i) => ({ ...glyph, x: i * 40 })));
const jpeg = new Uint8Array([0xff, 0xd8, 1, 2]);

function drawing(): PdfCanvas {
  const c = new PdfCanvas(letters);
  c.picture({ width: 2, height: 1, jpeg, alpha: new Uint8Array([0, 255]) }, 10, 20, 200, 100);
  c.group(0.5, 100, 50, 5, () => c.fillRect(0, 0, 100, 50));
  return c;
}
const page = { width: 1920, height: 1080 };
/** With everything packed laid open, for reading. The positions are then no longer right. */
const open = (file: string) => file.replace(/stream\n([^]*?)\nendstream/g, (all, data: string) => {
  try {
    return `stream\n${inflateSync(Buffer.from(data, "latin1")).toString("latin1")}\nendstream`;
  } catch {
    return all;
  }
});

async function write(title = "t"): Promise<string> {
  const pdf = new PdfWriter(title);
  return text(concat([
    pdf.begin(),
    await pdf.page({ ...page, drawing: drawing(), text: [{ text: "日本語 𠮷", x: 100, y: 200, width: 400, size: 80, angle: 0 }] }),
    await pdf.page({ ...page, drawing: drawing(), text: [{ text: "本", x: 0, y: 1080, width: 50, size: 50, angle: 90 }] }),
    pdf.end(),
  ]));
}

it("lists the position of every object", async () => {
  const file = await write();
  const start = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(file)?.[1]);
  expect(file.slice(start, start + 4)).toBe("xref");
  const offsets = [...file.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
  expect(offsets).toHaveLength(21);
  offsets.forEach((offset, i) => expect(file.slice(offset).startsWith(`${i + 1} 0 obj\n`)).toBe(true));
  for (const m of file.matchAll(/\/Length (\d+)>>\nstream\n/g))
    expect(file.slice(m.index + m[0].length + Number(m[1])).startsWith("\nendstream")).toBe(true);
});

it("keeps the text searchable, in place, with characters outside of the basic plane", async () => {
  const file = open(await write());
  expect(file).toContain("/MediaBox[0 0 1440 810]");
  expect(file).toContain("/Count 2/Kids[10 0 R 16 0 R]");
  // Six characters of 80 px in a line of 400 px. The baseline is 200 px below the top.
  expect(file).toContain("BT 3 Tr /T 60 Tf 100 Tz 1 0 0 1 75 660 Tm <00010002000300040005> Tj ET");
  expect(file).toContain("<0002> Tj");
  expect(file).toContain("<0005><d842dfb7>");
  // Clockwise in the slide is clockwise on the page.
  expect(file).toContain("Tz 0 -1 1 0 0 0 Tm");
});

it("writes any title", async () => expect(await write("題)(")).toContain("/Title<feff984c00290028>"));

it("mixes pictures and outlines, with their transparency", async () => {
  const file = open(await write());
  expect(file).toContain("q 0.75 0 0 -0.75 0 810 cm");
  expect(file).toContain("q /A1000 gs 200 0 0 -100 10 120 cm /P0 Do Q");
  expect(file).toContain("/A500<</ca 0.5/CA 0.5>>");
  expect(file).toContain("q /A500 gs /G0 Do Q");
  expect(file).toContain("/SMask 15 0 R");
  expect(file).toContain("/Subtype/Form/BBox[-5 -5 105 55]");
});

it("draws letters as outlines, or tells that it cannot", () => {
  const c = new PdfCanvas(letters);
  c.fillStyle = "#FF0000";
  c.save();
  expect(c.record(() => {
    c.save();
    c.fillStyle = "#00FF00";
    c.group(0.5, 1, 1, 0, () => c.fillText("a?", 0, 0));
  })).toBeNull();
  expect([c.fillStyle, c.groups.length, c.content]).toEqual(["#FF0000", 0, "q"]);
  const drawn = c.record(() => c.fillText("ab", 5, 9));
  expect(drawn).toContain("/A1000 gs 1 0 0 rg 1 0 0 RG");
  expect(drawn).toContain("q 0.08 0 0 -0.08 45 9 cm");
  expect(c.record(() => c.fillText("", 0, 0))).not.toBeNull();
  expect(() => c.fillText("?", 0, 0)).toThrow(NoOutlineError);
});

it("draws curves and gradients like a canvas", () => {
  const c = new PdfCanvas(letters);
  c.beginPath();
  c.arc(0, 0, 10, 0, Math.PI * 2);
  c.fill();
  expect(c.content.match(/ c$/gm)).toHaveLength(4);
  expect(c.content).toContain("10 0 m\n10 5.523 5.523 10 0 10 c");
  c.beginPath();
  c.arc(0, 0, 10, Math.PI / 2, 0, true);
  c.stroke();
  expect(c.content).toContain("0 10 m\n5.523 10 10 5.523 10 0 c");
  const g = c.createLinearGradient(0, 0, 10, 0);
  for (const [at, color] of [[0.5, "#0000ff"], [0, "#000000"], [0.5, "#ff0000"]] as const) g.addColorStop(at, color);
  c.fillStyle = g;
  c.fill("evenodd");
  expect(c.content).toContain("W* n /S0 sh Q");
  // Up to the hard edge, and from there on.
  expect(c.shadings[0]).toContain("/Functions[<</FunctionType 2/Domain[0 1]/C0[0 0 0]/C1[0 0 1]/N 1>><</FunctionType 2/Domain[0 1]/C0[1 0 0]/C1[1 0 0]/N 1>>]/Bounds[0.5]/Encode[0 1 0 1]");
});
