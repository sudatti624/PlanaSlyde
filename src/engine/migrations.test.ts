/**
 * Opens files of every schema version. The samples were written by the releases
 * themselves, not by hand, and use what each version had to offer. They must
 * never be changed. A new version needs a new sample.
 */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createImage, createShape, createSlide, createText } from "./factory";
import { isMediaAsset } from "./media";
import { DEFAULT_TRANSITION, SCHEMA_VERSION, type AssetInfo, type ImageAsset, type PlanaDocument } from "./model";
import { assetPath, deserializeDocument, mediaPaths, serializeDocument, type Files } from "./serialize";

type Json = Record<string, unknown>;
type Sample = Record<string, Json>;

const FOLDER = "src/engine/samples";
const VERSIONS = Array.from({ length: SCHEMA_VERSION }, (_, i) => i + 1);
const bytes = new Uint8Array(4);
const read = (version: number) => JSON.parse(readFileSync(`${FOLDER}/schema-${version}.json`, "utf8")) as Sample;

function open(sample: Sample): PlanaDocument {
  const files: Files = new Map(Object.entries(sample).map(([path, value]) => [path, new TextEncoder().encode(JSON.stringify(value))]));
  const media = new Set<string>();
  for (const info of Object.values(sample["document.json"]?.assets as Record<string, AssetInfo>))
    if (isMediaAsset(info)) media.add(assetPath(info));
    else files.set(assetPath(info), bytes);
  return deserializeDocument(files, media).doc;
}
const slidesOf = (sample: Sample) => Object.entries(sample).flatMap(([path, slide]) => (path.startsWith("slides/") ? [slide] : []));

it("has a sample of every version", () => {
  expect(readdirSync(FOLDER).sort()).toEqual(VERSIONS.map((v) => `schema-${v}.json`).sort());
  for (const v of VERSIONS) expect(read(v)["document.json"]?.schemaVersion).toBe(v);
});

describe.each(VERSIONS)("a file of version %i", (version) => {
  const sample = read(version);
  // Opened by each test, so that a failure names the version.
  const load = () => open(sample);

  it("keeps everything that it contains", () => {
    const doc = load();
    const { schemaVersion: _, ...meta } = sample["document.json"] as Json;
    expect(doc).toMatchObject({ ...meta, flow: sample["flows/main.json"] });
    expect(Object.keys(doc.slides)).toHaveLength(slidesOf(sample).length);
    for (const slide of slidesOf(sample)) expect(doc.slides[slide.id as string]).toMatchObject(slide);
  });

  it("gets the values of new objects for everything that it did not know", () => {
    const doc = load();
    const rect = { x: 0, y: 0, width: 1, height: 1 };
    const fresh: Record<string, object> = {
      text: createText("", "", rect), shape: createShape("", "ellipse", rect), image: createImage({ id: "", name: "" } as ImageAsset, rect),
    };
    for (const slide of slidesOf(sample)) {
      const opened = doc.slides[slide.id as string];
      expect(opened).toEqual({ ...createSlide(""), ...slide, nodes: opened?.nodes, animations: opened?.animations });
      for (const [i, old] of (slide.nodes as Json[]).entries()) {
        const model = fresh[old.type as string] as Json | undefined;
        if (model) expect(opened?.nodes[i]).toEqual({ ...model, ...old, ...(old.style ? { style: { ...(model.style as Json), ...(old.style as Json) } } : {}) });
      }
    }
    if (version === 1) for (const edge of doc.flow.edges) expect(edge).toMatchObject({ allowLoop: false, transition: DEFAULT_TRANSITION });
  });

  it("stays the same when it is saved and opened again", () => {
    const doc = load();
    const files = serializeDocument(doc, () => bytes);
    expect(deserializeDocument(files, new Set(mediaPaths(doc))).doc).toEqual(doc);
  });
});
