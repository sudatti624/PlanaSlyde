import { ContextMenu } from "radix-ui";
import { useEffect, useRef, useState, type DragEvent } from "react";
import { insertImages } from "@/editor/actions";
import { CanvasController } from "@/editor/CanvasController";
import { installShortcuts } from "@/editor/shortcuts";
import { setThumbnailRenderer } from "@/editor/thumbnails";
import { SceneRenderer } from "@/renderer/SceneRenderer";
import { useEditor, useT } from "../hooks";
import { CanvasMenu } from "./CanvasMenu";
import { FlowMenu } from "./FlowMenu";
import { SelectionBar } from "./SelectionBar";
import { TextEditor } from "./TextEditor";

interface CanvasViewProps {
  dark: boolean;
  controller: CanvasController | null;
  onReady: (controller: CanvasController | null) => void;
  insetLeft: number;
  insetRight: number;
  insetBottom: number;
}

/** Hosts the GPU canvas. React only creates it; drawing happens outside of React. */
export function CanvasView({ dark, controller, onReady, insetLeft, insetRight, insetBottom }: CanvasViewProps) {
  const t = useT();
  const view = useEditor((s) => s.view);
  const host = useRef<HTMLDivElement>(null);
  const [renderer, setRenderer] = useState<SceneRenderer | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let disposed = false;
    let dispose: (() => void) | undefined;
    // A canvas cannot get a second WebGL context after its renderer was destroyed.
    const canvas = document.createElement("canvas");
    canvas.className = "pointer-events-none absolute inset-0";
    element.prepend(canvas);
    SceneRenderer.create(canvas).then(
      (r) => {
        if (disposed) return r.destroy();
        const c = new CanvasController(element, r);
        const observer = new ResizeObserver(([entry]) => entry && c.resize(entry.contentRect.width, entry.contentRect.height));
        observer.observe(element);
        const removeShortcuts = installShortcuts(c);
        setThumbnailRenderer(r);
        setRenderer(r);
        onReady(c);
        if (import.meta.env.DEV || "__TAURI_INTERNALS__" in window) Object.assign(window, { __planaRenderer: r });
        dispose = () => {
          observer.disconnect();
          removeShortcuts();
          setThumbnailRenderer(null);
          onReady(null);
          c.dispose();
          r.destroy();
        };
      },
      (e: unknown) => {
        console.error(e);
        if (!disposed) setFailed(true);
      },
    );
    return () => {
      disposed = true;
      dispose?.();
      canvas.remove();
    };
  }, [onReady]);

  useEffect(() => controller?.setInsets({ top: 28, bottom: 88 + insetBottom, left: insetLeft + 20, right: insetRight + 20 }), [controller, insetLeft, insetRight, insetBottom]);
  useEffect(() => controller?.setDark(dark), [controller, dark]);
  useEffect(() => renderer?.setGridColor(dark ? "#3A3548" : "#DEDEDE", 1), [renderer, dark]);

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    if (controller && view === "slide") void insertImages([...e.dataTransfer.files], controller.worldAt(e.clientX, e.clientY));
  };

  if (failed) return <p role="alert" className="absolute inset-0 m-auto h-fit max-w-md text-center leading-relaxed">{t("errRenderer")}</p>;
  return (
    <>
      <ContextMenu.Root>
        <ContextMenu.Trigger asChild>
          <div
            ref={host}
            data-testid="canvas"
            tabIndex={-1}
            className="absolute inset-0 touch-none outline-none"
            onContextMenuCapture={(e) => controller?.selectAt(e.clientX, e.clientY)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={onDrop}
          />
        </ContextMenu.Trigger>
        {view === "flow" ? <FlowMenu controller={controller} /> : <CanvasMenu onFit={() => controller?.fit()} />}
      </ContextMenu.Root>
      {controller && <TextEditor controller={controller} />}
      {controller && view === "slide" && <SelectionBar controller={controller} insets={{ left: insetLeft, right: insetRight, bottom: insetBottom + 76 }} />}
    </>
  );
}
