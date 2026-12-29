/** The text field of the editor: one block for each paragraph, and a span for letters with a look of their own. */
import type { TextNode } from "@/engine/model";
import { styledRuns } from "@/engine/richText";

export function renderText(root: HTMLElement, node: TextNode, indents: readonly number[]): void {
  let at = 0;
  root.replaceChildren(...node.text.split(/\r\n?|\n/).map((text, i) => {
    const block = document.createElement("div");
    block.style.paddingLeft = `${indents[i] ?? 0}px`;
    if (!text) block.append(document.createElement("br"));
    else for (const r of styledRuns(node, at, at + text.length)) {
      const letters = node.text.slice(r.start, r.end);
      if (r.style === node.style) block.append(letters);
      else {
        const span = document.createElement("span");
        Object.assign(span.style, { fontWeight: String(r.style.fontWeight), fontStyle: r.style.italic ? "italic" : "normal", color: r.style.color });
        span.append(letters);
        block.append(span);
      }
    }
    at += text.length + 1;
    return block;
  }));
}

export const readField = (root: HTMLElement) => Array.from(root.childNodes, (c) => c.textContent ?? "").join("\n");

const lengthOf = (n: Node) => n.textContent?.length ?? 0;

/** Where a place in the page is in the text. */
export function placeIn(root: HTMLElement, node: Node, offset: number): number {
  const blocks = [...root.childNodes];
  const before = (count: number) => blocks.slice(0, count).reduce((sum, b) => sum + lengthOf(b) + 1, 0);
  if (node === root) return Math.min(before(offset), Math.max(0, before(blocks.length) - 1));
  const index = blocks.findIndex((b) => b.contains(node));
  const block = blocks[index];
  if (!block) return 0;
  const range = document.createRange();
  range.setStart(block, 0);
  range.setEnd(node, offset);
  return before(index) + range.toString().length;
}

function pointAt(root: HTMLElement, place: number): [Node, number] {
  let rest = place;
  for (const block of root.childNodes) {
    const length = lengthOf(block);
    if (rest > length) {
      rest -= length + 1;
      continue;
    }
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (rest <= lengthOf(n)) return [n, rest];
      rest -= lengthOf(n);
    }
    return [block, 0];
  }
  return [root, root.childNodes.length];
}

export interface TextRange { start: number; end: number }

export function selectIn(root: HTMLElement, { start, end }: TextRange): void {
  document.getSelection()?.setBaseAndExtent(...pointAt(root, start), ...pointAt(root, end));
}

export function selectionIn(root: HTMLElement): TextRange | null {
  const selection = document.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null;
  return { start: placeIn(root, range.startContainer, range.startOffset), end: placeIn(root, range.endContainer, range.endOffset) };
}
