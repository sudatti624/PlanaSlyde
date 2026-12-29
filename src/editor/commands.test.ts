import { beforeEach, describe, expect, it } from "vitest";
import { commandFor, comboOf, COMMANDS, isAllowed, keyOf, setShortcut } from "./commands";
import { settingsStore, updateSettings } from "./settings";

const press = (key: string, code = "", held: Partial<Record<"ctrlKey" | "shiftKey" | "altKey" | "metaKey", boolean>> = {}) =>
  comboOf({ key, code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...held });

beforeEach(() => updateSettings({ shortcuts: {} }));

describe("keys", () => {
  it("has names for combinations on different keyboards", () => {
    expect(press("z", "KeyZ", { ctrlKey: true })).toBe("Ctrl+Z");
    expect(press("Z", "KeyZ", { ctrlKey: true, shiftKey: true })).toBe("Ctrl+Shift+Z");
    expect([press("}", "BracketRight", { ctrlKey: true, shiftKey: true }), press("]", "BracketRight", { ctrlKey: true })]).toEqual(["Ctrl+Shift+]", "Ctrl+]"]);
    expect([press("+", "Equal", { ctrlKey: true, shiftKey: true }), press("=", "Equal", { ctrlKey: true }), press(";", "Semicolon", { ctrlKey: true })]).toEqual(["Ctrl++", "Ctrl++", "Ctrl++"]);
    expect([press("!", "Digit1", { shiftKey: true }), press("F5", "F5"), press(" ", "Space")]).toEqual(["Shift+1", "F5", "Space"]);
    expect([press("Control", "", { ctrlKey: true }), press("k", "KeyK", { ctrlKey: true, altKey: true }), press("Process")]).toEqual([null, null, null]);
  });
  it("gives every key to one command only", () => {
    const keys = COMMANDS.flatMap((c) => c.key ?? []);
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(COMMANDS.map((c) => c.id)).size).toBe(COMMANDS.length);
    expect(keys.filter((k) => !isAllowed(k))).toEqual([]);
    expect(["Escape", "Shift+Enter", "Ctrl+C", "Ctrl+V", "ArrowUp", "Delete", "Ctrl+Y"].filter(isAllowed)).toEqual([]);
  });
  it("moves a key from one command to the other, and back", () => {
    setShortcut("duplicate", "Ctrl+G");
    expect([commandFor("Ctrl+G")?.id, keyOf("group"), commandFor("Ctrl+D")]).toEqual(["duplicate", null, undefined]);
    setShortcut("group", undefined);
    expect([commandFor("Ctrl+G")?.id, keyOf("duplicate")]).toEqual(["group", null]);
    setShortcut("duplicate", undefined);
    expect(settingsStore.getState().shortcuts).toEqual({});
    expect(commandFor("Ctrl+Y")?.id).toBe("redo");
  });
});
