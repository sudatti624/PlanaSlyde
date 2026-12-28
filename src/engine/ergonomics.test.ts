import { describe, expect, it } from "vitest";
import { addNodes, moveNode } from "./commands";
import { createDocument, createShape } from "./factory";
import { snapSides } from "./snap";
import { handleAtPoint, HANDLES } from "./transform";

const box = { x: 0, y: 0, width: 200, height: 100, rotation: 0 };
describe("handles", () => {
  const at = (x: number, y: number, f = box, zoom = 1) => handleAtPoint(f, { x, y }, HANDLES, zoom);
  it("are reachable around the corners and along the edges", () => {
    expect(at(-9, -9)).toBe("nw");
    expect(at(205, 104)).toBe("se");
    expect(at(60, -5)).toBe("n");
    expect(at(203, 75)).toBe("e");
    expect(at(100, 50)).toBeNull();
    expect(at(230, 50)).toBeNull();
  });
  it("leave room to move small objects, also when zoomed out", () => {
    expect(at(10, 10, { ...box, width: 20, height: 20 })).toBeNull();
    expect(at(100, 50, box, 0.1)).toBeNull();
    expect(at(-60, 0, box, 0.1)).toBe("nw");
  });
  it("follow the rotation", () => {
    // Turned by 90 degrees, the right side points down.
    expect(at(100, 153, { ...box, rotation: 90 })).toBe("e");
  });
});
it("snaps only the dragged side while resizing", () => {
  const target = { x: 300, y: 500, width: 50, height: 50 };
  const snap = snapSides({ x: 0, y: 0, width: 297, height: 100 }, { x: 1, y: 0 }, [target], 6);
  expect(snap).toMatchObject({ dx: 3, dy: 0 });
  expect(snapSides({ x: 297, y: 0, width: 100, height: 100 }, { x: 1, y: 0 }, [target], 6).dx).toBe(0);
});
it("moves an object to a place in the painting order", () => {
  const doc = createDocument("t", "1");
  const id = doc.slideOrder[0] ?? "";
  const nodes = ["a", "b", "c"].map((n) => createShape(n, "ellipse", box));
  const next = addNodes(doc, id, nodes);
  const order = (to: number) => moveNode(next, id, nodes[0]?.id ?? "", to).slides[id]?.nodes.map((n) => n.name).join("");
  expect([order(0), order(1), order(9)]).toEqual(["abc", "bac", "bca"]);
  expect(moveNode(next, id, nodes[0]?.id ?? "", 0)).toBe(next);
});
