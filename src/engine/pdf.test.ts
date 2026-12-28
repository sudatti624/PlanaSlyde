import { expect, it } from "vitest";
import { concat, PdfWriter } from "./pdf";

const text = (bytes: Uint8Array) => String.fromCharCode(...bytes);
const page = { width: 1920, height: 1080, jpeg: new Uint8Array([0xff, 0xd8, 1, 2]), pixelWidth: 2, pixelHeight: 1 };

function write(title = "t"): string {
  const pdf = new PdfWriter(title);
  return text(concat([
    pdf.begin(),
    pdf.page({ ...page, text: [{ text: "日本語 𠮷", x: 100, y: 200, width: 400, size: 80, angle: 0 }] }),
    pdf.page({ ...page, text: [{ text: "本", x: 0, y: 1080, width: 50, size: 50, angle: 90 }] }),
    pdf.end(),
  ]));
}

it("lists the position of every object", () => {
  const file = write();
  const start = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(file)?.[1]);
  expect(file.slice(start, start + 4)).toBe("xref");
  const offsets = [...file.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
  expect(offsets).toHaveLength(15);
  offsets.forEach((offset, i) => expect(file.slice(offset).startsWith(`${i + 1} 0 obj\n`)).toBe(true));
  for (const m of file.matchAll(/\/Length (\d+)>>\nstream\n/g))
    expect(file.slice(m.index + m[0].length + Number(m[1])).startsWith("\nendstream")).toBe(true);
});

it("keeps the text searchable, in place, with characters outside of the basic plane", () => {
  const file = write();
  expect(file).toContain("/MediaBox[0 0 1440 810]");
  expect(file).toContain("/Count 2/Kids[10 0 R 13 0 R]");
  // Six characters of 80 px in a line of 400 px. The baseline is 200 px below the top.
  expect(file).toContain("BT 3 Tr /T 60 Tf 100 Tz 1 0 0 1 75 660 Tm <00010002000300040005> Tj ET");
  expect(file).toContain("<0002> Tj");
  expect(file).toContain("<0005><d842dfb7>");
  // Clockwise in the slide is clockwise on the page.
  expect(file).toContain("Tz 0 -1 1 0 0 0 Tm");
});

it("writes any title", () => expect(write("題)(")).toContain("/Title<feff984c00290028>"));
