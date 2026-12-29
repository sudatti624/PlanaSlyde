import { useEffect, useRef, type CSSProperties } from "react";
import { finishTextEditing, refitWhenFontsReady, typeText } from "@/editor/actions";
import type { CanvasController } from "@/editor/CanvasController";
import { currentSlide } from "@/editor/editorStore";
import type { TextNode } from "@/engine/model";
import { cssFontFamily, layoutText, measureLines, textBackdrop, underlines } from "@/renderer/text";
import { useEditor, useSlide, useT } from "../hooks";

/** A native text field placed over the canvas, so that input methods work as usual. */
export function TextEditor({ controller }: { controller: CanvasController }) {
  const editing = useEditor((s) => s.editing);
  const node = useSlide()?.nodes.find((n) => n.id === editing?.nodeId);
  return node?.type === "text" ? <TextField key={node.id} controller={controller} node={node} /> : null;
}

function TextField({ controller, node }: { controller: CanvasController; node: TextNode }) {
  const t = useT();
  const layer = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const { style } = node;
  const { background, outline } = style;
  const height = style.fontSize * style.lineHeight;
  // Slanted letters lean out of the box. The field would cut them off at its edge.
  const lean = style.italic ? style.fontSize * 0.25 : 0;
  const letters: CSSProperties = {
    fontFamily: cssFontFamily(style),
    fontSize: style.fontSize,
    fontWeight: style.fontWeight,
    fontStyle: style.italic ? "italic" : "normal",
    lineHeight: `${height}px`,
    letterSpacing: style.letterSpacing,
    color: style.color,
    ...(outline && { WebkitTextStroke: `${outline.width * 2}px ${outline.color}`, paintOrder: "stroke fill" }),
  };

  useEffect(
    () =>
      controller.onViewport((v) => {
        if (layer.current) layer.current.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.zoom})`;
      }),
    [controller],
  );
  useEffect(() => {
    // Wait for the pointer event that opened the editor to finish moving the focus.
    const frame = requestAnimationFrame(() => {
      field.current?.focus({ preventScroll: true });
      field.current?.select();
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      <div ref={layer} className="absolute top-0 left-0 origin-top-left">
        <div className="absolute" style={{ left: node.x, top: node.y, width: node.width, height: node.height, transform: `rotate(${node.rotation}deg)`, opacity: node.opacity }}>
        {background && textBackdrop(node).map(({ x, y, width, height }, i) => (
          <div key={i} className="absolute" style={{ left: x, top: y, width, height, borderRadius: background.radius, background: background.color, opacity: background.opacity }} />
        ))}
        {/* The browser would also underline the spaces at the end of a line. */}
        {underlines(node).map(({ x, y, width, height: thickness }, i) => (
          <div key={i} data-underline className="absolute" style={{ left: x, top: y, width, height: thickness, background: style.color, ...(outline && { boxShadow: `0 0 0 ${outline.width}px ${outline.color}` }) }} />
        ))}
        {style.list !== "none" && measureLines(node).map(({ marker }, i) => marker && (
          <span key={i} aria-hidden className="absolute whitespace-pre" style={{ ...letters, left: marker.x, top: i * height }}>{marker.text}</span>
        ))}
        <textarea
          ref={field}
          aria-label={t("text")}
          defaultValue={node.text}
          spellCheck={false}
          className="pointer-events-auto absolute top-0 resize-none overflow-hidden border-0 bg-transparent p-0 outline-none select-text"
          style={{
            left: -lean,
            width: node.width + lean * 2,
            height: node.height,
            paddingLeft: lean + layoutText(node).indent,
            paddingRight: lean,
            ...letters,
            caretColor: "#8068F5",
            textAlign: style.align,
            whiteSpace: "pre-wrap",
            lineBreak: "strict",
            overflowWrap: "anywhere",
          }}
          onChange={(e) => {
            typeText(e.target.value);
            const current = currentSlide()?.nodes.find((n) => n.id === node.id);
            if (current) void refitWhenFontsReady([current]);
          }}
          onBlur={finishTextEditing}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Escape" || (e.key === "Enter" && e.ctrlKey)) {
              e.preventDefault();
              e.stopPropagation();
              finishTextEditing();
            }
          }}
        />
        </div>
      </div>
    </div>
  );
}
