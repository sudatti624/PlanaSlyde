/** Parts of an Office file and the relations between them. */
import type { Files } from "../serialize";
import { parseXml, type XmlNode } from "./xml";

/** What PowerPoint calls the ways to go. */
export const JUMPS = { next: "nextslide", previous: "previousslide", first: "firstslide", last: "lastslide", end: "endshow" } as const;

export class OfficeFormatError extends Error {
  override name = "OfficeFormatError";
}

export interface Relation { id: string; type: string; /** Path of a part, or an address outside of the file. */ target: string; external: boolean }

export class Package {
  private readonly parsed = new Map<string, XmlNode | null>();
  private readonly relations = new Map<string, Map<string, Relation>>();

  constructor(readonly files: Files) {}

  /** Null when the part is missing or damaged. */
  part(path: string | null | undefined): XmlNode | null {
    if (!path) return null;
    let node = this.parsed.get(path);
    if (node === undefined) {
      const bytes = this.files.get(path);
      try {
        node = bytes ? parseXml(new TextDecoder().decode(bytes)) : null;
      } catch (e) {
        console.warn(`${path} could not be read`, e);
        node = null;
      }
      this.parsed.set(path, node);
    }
    return node;
  }

  relationsOf(path: string): Map<string, Relation> {
    let list = this.relations.get(path);
    if (!list) {
      list = new Map();
      const slash = path.lastIndexOf("/");
      const folder = path.slice(0, slash + 1);
      for (const { attrs } of this.part(`${folder}_rels/${path.slice(slash + 1)}.rels`)?.children ?? []) {
        const { Id: id = "", Type: type = "", Target: target = "" } = attrs;
        const external = attrs.TargetMode === "External";
        list.set(id, { id, type: type.slice(type.lastIndexOf("/") + 1), target: external ? target : resolve(folder, target), external });
      }
      this.relations.set(path, list);
    }
    return list;
  }

  /** Path of the first related part of a type. */
  related(path: string | null, type: string): string | null {
    if (!path) return null;
    for (const r of this.relationsOf(path).values()) if (r.type === type && !r.external) return r.target;
    return null;
  }

  target(path: string, id: string | undefined): string | null {
    const r = id === undefined ? undefined : this.relationsOf(path).get(id);
    return r && !r.external ? r.target : null;
  }
}

function resolve(folder: string, target: string): string {
  const parts: string[] = [];
  for (const p of (target.startsWith("/") ? target : folder + target).split("/")) {
    if (p === "..") parts.pop();
    else if (p !== "" && p !== ".") parts.push(p);
  }
  return parts.join("/");
}
