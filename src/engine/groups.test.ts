import { describe, expect, it } from "vitest";
import { addNodes, alignNodes, cloneNodes, distributeNodes, removeNodes } from "./commands";
import { createDocument, createShape } from "./factory";
import { canGroup, canUngroup, groupNodes, pickUnit, selectionUnits, ungroupNodes } from "./groups";

const start = () => {
  const doc = createDocument("t", "1");
  const slide = doc.slideOrder[0] ?? "";
  const nodes = ["a", "b", "c", "d"].map((n, i) => ({ ...createShape(n, "ellipse", { x: i * 100, y: i * 50, width: 40, height: 40 }), id: n }));
  return { doc: addNodes(doc, slide, nodes), slide };
};
const nodesOf = ({ slide }: { slide: string }, doc: ReturnType<typeof start>["doc"]) => doc.slides[slide]?.nodes ?? [];
const order = (list: readonly { name: string }[]) => list.map((n) => n.name).join("");

describe("groups", () => {
  it("bring their members together and dissolve again", () => {
    const s = start();
    const grouped = groupNodes(s.doc, s.slide, ["a", "c"]);
    expect(order(nodesOf(s, grouped))).toBe("bacd");
    expect(selectionUnits(nodesOf(s, grouped), ["a", "c", "d"]).map((u) => u.ids)).toEqual([["a", "c"], ["d"]]);
    // One group is one thing: there is nothing to group it with.
    expect(canGroup(nodesOf(s, grouped), ["a", "c"])).toBe(false);
    expect(canUngroup(nodesOf(s, grouped), ["a"])).toBe(false);
    const free = ungroupNodes(grouped, s.slide, ["a", "c"]);
    expect(nodesOf(s, free).every((n) => n.groups.length === 0)).toBe(true);
  });

  it("nest, and are entered level by level", () => {
    const s = start();
    const inner = groupNodes(s.doc, s.slide, ["a", "b"]);
    const outer = groupNodes(inner, s.slide, ["a", "b", "c"]);
    const nodes = nodesOf(s, outer);
    const a = nodes.find((n) => n.id === "a");
    if (!a) throw new Error();
    expect(pickUnit(nodes, a, []).ids).toEqual(["a", "b", "c"]);
    expect(pickUnit(nodes, a, a.groups.slice(0, 1)).ids).toEqual(["a", "b"]);
    expect(pickUnit(nodes, a, a.groups).ids).toEqual(["a"]);
    // Leaves a group that the object is not in.
    expect(pickUnit(nodes, a, ["other"])).toEqual({ ids: ["a", "b", "c"], scope: [] });
    // Only the outer level goes.
    expect(selectionUnits(nodesOf(s, ungroupNodes(outer, s.slide, ["a", "b", "c"])), ["a", "b", "c"])).toHaveLength(2);
  });

  it("group inside of a group", () => {
    const s = start();
    const outer = groupNodes(s.doc, s.slide, ["a", "b", "c"]);
    const nodes = nodesOf(s, groupNodes(outer, s.slide, ["b", "c"]));
    const [a, b, c] = ["a", "b", "c"].map((id) => nodes.find((n) => n.id === id)?.groups);
    expect(a).toHaveLength(1);
    expect(b).toEqual(c);
    expect(b?.[0]).toBe(a?.[0]);
    expect(b).toHaveLength(2);
  });

  it("are copied as new groups, but members copied alone stay inside", () => {
    const s = start();
    const nodes = nodesOf(s, groupNodes(s.doc, s.slide, ["a", "b"]));
    const members = nodes.filter((n) => n.groups.length > 0);
    const whole = cloneNodes(members, 0, nodes);
    expect(whole[0]?.groups).toEqual(whole[1]?.groups);
    expect(whole[0]?.groups).not.toEqual(members[0]?.groups);
    expect(cloneNodes(members.slice(0, 1), 0, nodes)[0]?.groups).toEqual(members[0]?.groups);
    expect(cloneNodes(members.slice(0, 1))[0]?.groups).not.toEqual(members[0]?.groups);
  });

  it("keep their arrangement when they are aligned or spaced", () => {
    const s = start();
    const grouped = groupNodes(s.doc, s.slide, ["a", "b"]);
    const x = (doc: typeof s.doc, id: string) => nodesOf(s, doc).find((n) => n.id === id)?.x ?? NaN;
    const alone = alignNodes(grouped, s.slide, ["a", "b"], "right");
    expect([x(alone, "a"), x(alone, "b")]).toEqual([1780, 1880]);
    const together = alignNodes(grouped, s.slide, ["a", "b", "d"], "left");
    expect([x(together, "a"), x(together, "b"), x(together, "d")]).toEqual([0, 100, 0]);
    expect(distributeNodes(grouped, s.slide, ["a", "b", "d"], "x")).toBe(grouped);
  });

  it("disappear with their second to last member", () => {
    const s = start();
    const grouped = groupNodes(s.doc, s.slide, ["a", "b"]);
    expect(nodesOf(s, removeNodes(grouped, s.slide, ["a"])).every((n) => n.groups.length === 0)).toBe(true);
  });
});
