/**
 * Writes PDF files page by page, so that long presentations never have to fit
 * into memory at once. A page holds outlines and pictures. Its text lies on top,
 * invisible, so that it can be searched, selected and read aloud.
 */
import { num, type PdfCanvas } from "./pdfCanvas";

/** One line of text. Angle in degrees, clockwise, around the start of the baseline. */
export interface TextRun { text: string; x: number; y: number; width: number; size: number; angle: number }
export interface PdfPage { width: number; height: number; drawing: Pick<PdfCanvas, "content" | "alphas" | "shadings" | "pictures" | "groups">; text: readonly TextRun[] }

/** Slides are measured in CSS pixels, PDF in points. */
const POINTS = 0.75;
const CATALOG = 1, PAGES = 2, FONT = 3, CID_FONT = 4, DESCRIPTOR = 5, FONT_FILE = 6, GLYPH_MAP = 7, TO_UNICODE = 8, INFO = 9;
const FIRST_FREE = 10;
const MAX_CODE = 0xffff;

const latin = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const hex = (n: number, digits = 4) => n.toString(16).padStart(digits, "0");
const utf16 = (s: string) => Array.from({ length: s.length }, (_, i) => hex(s.charCodeAt(i))).join("");

async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const packed = new Blob([new Uint8Array(data)]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(packed).arrayBuffer());
}

export function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export class PdfWriter {
  private position = 0;
  private readonly offsets: number[] = [];
  private readonly pages: number[] = [];
  /** Our own codes for the characters in use. The font maps them back to Unicode. */
  private readonly codes = new Map<string, number>();
  private next = FIRST_FREE;

  constructor(private readonly title: string) {}

  begin(): Uint8Array {
    // The second line marks the file as binary.
    return this.advance([latin("%PDF-1.7\n%\xe2\xe3\xcf\xd3\n")]);
  }

  async page(p: PdfPage): Promise<Uint8Array> {
    const { drawing } = p;
    const take = () => this.next++;
    const [id, content, resources] = [take(), take(), take()];
    this.pages.push(id);
    const [w, h] = [num(p.width * POINTS), num(p.height * POINTS)];
    const text = p.text.map((run) => this.textCommand(run, p.height)).join("");
    const groups = drawing.groups.map((g) => ({ ...g, id: take() }));
    const pictures = drawing.pictures.map((picture) => ({ ...picture, id: take(), mask: picture.alpha ? take() : 0 }));
    const states = [...drawing.alphas].map((a) => `/A${a}<</ca ${num(a / 1000)}/CA ${num(a / 1000)}>>`).join("");
    const objects = [...groups.map((g, i) => `/G${i} ${g.id} 0 R`), ...pictures.map((g, i) => `/P${i} ${g.id} 0 R`)].join("");
    const image = (width: number, height: number, space: string) => `/Type/XObject/Subtype/Image/Width ${width}/Height ${height}/ColorSpace/${space}/BitsPerComponent 8`;
    const packed = "/Filter/FlateDecode";
    // Slides are measured downwards from the top, pages upwards from the bottom.
    const page = latin(`q ${POINTS} 0 0 ${-POINTS} 0 ${h} cm\n${drawing.content}\nQ\n${text}`);
    const parts = [
      this.object(id, `<</Type/Page/Parent ${PAGES} 0 R/MediaBox[0 0 ${w} ${h}]/Group<</S/Transparency/CS/DeviceRGB>>/Contents ${content} 0 R/Resources ${resources} 0 R>>`),
      this.object(content, packed, await deflate(page)),
      this.object(resources, `<</Font<</T ${FONT} 0 R>>/ExtGState<<${states}>>/XObject<<${objects}>>/Shading<<${drawing.shadings.map((s, i) => `/S${i}${s}`).join("")}>>>>`),
    ];
    for (const g of groups)
      parts.push(this.object(g.id, `/Type/XObject/Subtype/Form/BBox[${g.box.map(num).join(" ")}]/Group<</S/Transparency/CS/DeviceRGB>>/Resources ${resources} 0 R${packed}`, await deflate(latin(g.content))));
    for (const { id: own, width, height, jpeg, alpha, mask } of pictures) {
      parts.push(this.object(own, `${image(width, height, "DeviceRGB")}/Filter/DCTDecode${alpha ? `/SMask ${mask} 0 R` : ""}`, jpeg));
      if (alpha) parts.push(this.object(mask, `${image(width, height, "DeviceGray")}${packed}`, await deflate(alpha)));
    }
    return concat(parts);
  }

  end(): Uint8Array {
    const count = this.codes.size + 1;
    const glyphs = new Uint8Array(count * 2);
    for (let i = 0; i < count; i++) glyphs[i * 2 + 1] = 1;
    const font = emptyFont();
    const parts = [
      this.object(CATALOG, `<</Type/Catalog/Pages ${PAGES} 0 R/ViewerPreferences<</DisplayDocTitle true>>>>`),
      this.object(PAGES, `<</Type/Pages/Count ${this.pages.length}/Kids[${this.pages.map((id) => `${id} 0 R`).join(" ")}]>>`),
      this.object(FONT, `<</Type/Font/Subtype/Type0/BaseFont/PlanaSlydeText/Encoding/Identity-H/DescendantFonts[${CID_FONT} 0 R]/ToUnicode ${TO_UNICODE} 0 R>>`),
      this.object(CID_FONT, `<</Type/Font/Subtype/CIDFontType2/BaseFont/PlanaSlydeText/CIDSystemInfo<</Registry(Adobe)/Ordering(Identity)/Supplement 0>>/FontDescriptor ${DESCRIPTOR} 0 R/DW 1000/CIDToGIDMap ${GLYPH_MAP} 0 R>>`),
      this.object(DESCRIPTOR, `<</Type/FontDescriptor/FontName/PlanaSlydeText/Flags 4/FontBBox[0 -200 1000 800]/ItalicAngle 0/Ascent 800/Descent -200/CapHeight 700/StemV 80/FontFile2 ${FONT_FILE} 0 R>>`),
      this.object(FONT_FILE, `/Length1 ${font.length}`, font),
      this.object(GLYPH_MAP, "", glyphs),
      this.object(TO_UNICODE, "", latin(this.unicodeMap())),
      this.object(INFO, `<</Title<feff${utf16(this.title)}>/Producer(PlanaSlyde)>>`),
    ];
    const start = this.position;
    const rows = this.offsets.slice(1).map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
    const size = this.offsets.length;
    parts.push(latin(`xref\n0 ${size}\n0000000000 65535 f \n${rows}trailer\n<</Size ${size}/Root ${CATALOG} 0 R/Info ${INFO} 0 R>>\nstartxref\n${start}\n%%EOF\n`));
    return concat(parts);
  }

  private advance(parts: readonly Uint8Array[]): Uint8Array {
    const out = concat(parts);
    this.position += out.length;
    return out;
  }

  /** With a stream, `body` holds the entries of its dictionary. */
  private object(id: number, body: string, stream?: Uint8Array): Uint8Array {
    this.offsets[id] = this.position;
    if (!stream) return this.advance([latin(`${id} 0 obj\n${body}\nendobj\n`)]);
    return this.advance([latin(`${id} 0 obj\n<<${body}/Length ${stream.length}>>\nstream\n`), stream, latin("\nendstream\nendobj\n")]);
  }

  private textCommand({ text, x, y, width, size, angle }: TextRun, pageHeight: number): string {
    const characters = [...text];
    if (characters.length === 0 || width <= 0 || size <= 0) return "";
    const codes = characters.map((c) => {
      let code = this.codes.get(c);
      if (code === undefined) this.codes.set(c, (code = Math.min(MAX_CODE, this.codes.size + 1)));
      return hex(code);
    });
    const r = (-angle * Math.PI) / 180;
    const [cos, sin] = [Math.cos(r), Math.sin(r)].map((n) => String(Math.round(n * 1e6) / 1e6));
    const back = String(Math.round(-Math.sin(r) * 1e6) / 1e6);
    // Every glyph is one em wide. Stretching the line gives it the width it has in the picture.
    const stretch = num((100 * width) / (characters.length * size));
    return `BT 3 Tr /T ${num(size * POINTS)} Tf ${stretch} Tz ${cos} ${sin} ${back} ${cos} ${num(x * POINTS)} ${num((pageHeight - y) * POINTS)} Tm <${codes.join("")}> Tj ET\n`;
  }

  private unicodeMap(): string {
    const rows = [...this.codes].map(([c, code]) => `<${hex(code)}><${utf16(c)}>`);
    const blocks: string[] = [];
    // The format allows 100 entries per block.
    for (let i = 0; i < rows.length; i += 100) {
      const block = rows.slice(i, i + 100);
      blocks.push(`${block.length} beginbfchar\n${block.join("\n")}\nendbfchar\n`);
    }
    return `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo<</Registry(Adobe)/Ordering(UCS)/Supplement 0>>def\n/CMapName/Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000><ffff>\nendcodespacerange\n${blocks.join("")}endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n`;
  }
}

/** A TrueType font with two glyphs and no outlines. Viewers insist on a font even for invisible text. */
function emptyFont(): Uint8Array {
  const table = (size: number, values: readonly (readonly [at: number, value: number, bytes?: 4])[]) => {
    const view = new DataView(new ArrayBuffer(size));
    for (const [at, value, bytes] of values) {
      if (bytes) view.setUint32(at, value);
      else view.setUint16(at, value);
    }
    return new Uint8Array(view.buffer);
  };
  const descent = 0x10000 - 200;
  const tables: [string, Uint8Array][] = [
    ["glyf", new Uint8Array(4)],
    ["head", table(54, [[0, 0x10000, 4], [4, 0x10000, 4], [12, 0x5f0f3cf5, 4], [18, 1000], [38, descent], [40, 1000], [42, 800], [46, 8], [48, 2]])],
    ["hhea", table(36, [[0, 0x10000, 4], [4, 800], [6, descent], [10, 1000], [34, 1]])],
    ["hmtx", table(6, [[0, 1000]])],
    ["loca", new Uint8Array(6)],
    ["maxp", table(32, [[0, 0x10000, 4], [4, 2], [14, 1]])],
  ];
  const sum = (data: Uint8Array) => {
    let total = 0;
    for (let i = 0; i < data.length; i += 4) total = (total + (((data[i] ?? 0) << 24) | ((data[i + 1] ?? 0) << 16) | ((data[i + 2] ?? 0) << 8) | (data[i + 3] ?? 0))) >>> 0;
    return total;
  };
  const header = new DataView(new ArrayBuffer(12 + tables.length * 16));
  header.setUint32(0, 0x10000);
  // Values for a binary search over six tables.
  [tables.length, 64, 2, 32].forEach((v, i) => header.setUint16(4 + i * 2, v));
  let offset = header.byteLength;
  const bodies: Uint8Array[] = [];
  tables.forEach(([tag, data], i) => {
    const at = 12 + i * 16;
    [...tag].forEach((c, k) => header.setUint8(at + k, c.charCodeAt(0)));
    header.setUint32(at + 4, sum(data));
    header.setUint32(at + 8, offset);
    header.setUint32(at + 12, data.length);
    const padded = new Uint8Array(Math.ceil(data.length / 4) * 4);
    padded.set(data);
    bodies.push(padded);
    offset += padded.length;
  });
  const font = concat([new Uint8Array(header.buffer), ...bodies]);
  // Makes the checksum of the whole font come out right.
  const head = 12 + tables.length * 16 + 4;
  new DataView(font.buffer).setUint32(head + 8, (0xb1b0afba - sum(font)) >>> 0);
  return font;
}
