import { describe, expect, it } from "vitest";
import { createDocument } from "@/engine/factory";
import type { McpCall } from "@/platform";
import { loadDocument } from "../documentStore";
import { affectedNames } from "./session";

const call = (args: unknown): McpCall => ({ id: 1, clientId: "c", clientName: "App", tool: "delete_objects", arguments: args, permission: "deleteObjects", ask: true });

describe("affectedNames", () => {
  it("names slides, and nothing that is not one", () => {
    const doc = createDocument("t", "First");
    loadDocument(doc, null);
    const [slideId] = doc.slideOrder;
    expect(affectedNames(call({ slideId, objectIds: ["nope"] }))).toEqual(["1. First"]);
    for (const name of ["constructor", "__proto__", "toString", "nope"]) {
      expect(affectedNames(call({ slideId: name, objectIds: ["a"] }))).toEqual([]);
      expect(affectedNames(call({ slideIds: [name] }))).toEqual([]);
    }
  });
});
