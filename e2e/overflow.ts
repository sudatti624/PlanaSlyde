import type { Page } from "@playwright/test";

/** Text that is cut off, leaves its box, or breaks inside of a button. An ellipsis is fine. */
export const findOverflow = (page: Page) =>
  page.evaluate(() => {
    const found = new Set<string>();
    const nameOf = (e: Element) => `${e.tagName.toLowerCase()} "${(e instanceof HTMLInputElement ? e.value : (e.textContent ?? "")).trim().slice(0, 40)}"`;
    const lines = (e: Element) => {
      const tops = new Set<number>();
      for (const n of e.childNodes) {
        if (n.nodeType !== Node.TEXT_NODE) continue;
        const words = document.createRange();
        words.selectNodeContents(n);
        for (const r of words.getClientRects()) tops.add(Math.round(r.top));
      }
      return tops.size;
    };
    for (const e of document.querySelectorAll<HTMLElement>("body *")) {
      if (!e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || e.closest(".sr-only, [aria-hidden=true]")) continue;
      const box = e.getBoundingClientRect();
      if (box.width < 2) continue;
      if (e.matches("[role=toolbar], header") && e.scrollWidth > e.clientWidth + 1) found.add(`too narrow: ${e.getAttribute("aria-label") ?? e.tagName}`);
      const input = e instanceof HTMLInputElement && e.type === "text";
      if (!input && ![...e.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim())) continue;
      if (getComputedStyle(e).textOverflow === "ellipsis") continue;
      if (e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 1) found.add(`cut: ${nameOf(e)}`);
      const range = document.createRange();
      range.selectNodeContents(e);
      const text = input ? box : range.getBoundingClientRect();
      if (text.left < -1 || text.right > innerWidth + 1) found.add(`outside of the window: ${nameOf(e)}`);
      if (e.closest("button, [role=tab], [role=menuitem]") && lines(e) > 1) found.add(`broken into lines: ${nameOf(e)}`);
      for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
        const style = getComputedStyle(p);
        if (style.textOverflow === "ellipsis") break;
        if (style.overflowX === "visible" && style.backgroundColor === "rgba(0, 0, 0, 0)") continue;
        const outer = p.getBoundingClientRect();
        if (text.right > outer.right + 1.5 || text.left < outer.left - 1.5) found.add(`leaves its box: ${nameOf(e)}`);
        break;
      }
    }
    return [...found];
  });
