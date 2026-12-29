import { composeDocument, composeSlide } from "@/engine/masters";
/** Connects pointer input, the stores and the renderer. Runs outside of React. */
import { createText, fitTextBox } from "@/engine/factory";
import { defaultRoute } from "@/engine/flow";
import { flowBounds } from "@/engine/flowGeometry";
import { centerOf, cornersOf, rotatePoint, toDegrees, unionBounds, type Point } from "@/engine/geometry";
import { hitTest } from "@/engine/hitTest";
import { polygonPath } from "@/engine/path";
import { pickUnit } from "@/engine/groups";
import type { Flow, PlanaDocument, Slide } from "@/engine/model";
import { cellAt, cellRange, changeCells, dividerAt, rangeRect, textsOf, type CellAddress } from "@/engine/table";
import { HANDLES, handleAtPoint, handleDirection, selectionFrame, type Handle } from "@/engine/transform";
import { fitRect, toWorld, zoomAt, type Insets, type Viewport } from "@/engine/viewport";
import { EMPTY_OVERLAY, rotateHandlePosition, type OverlayState } from "@/renderer/Overlay";
import type { SceneRenderer } from "@/renderer/SceneRenderer";
import { isImageAsset } from "@/engine/media";
import { cssFontFamily, loadFonts } from "@/renderer/text";
import { finishTextEditing, startCellEditing, startTextEditing } from "./actions";
import { assetBytes, onAssetRegistered } from "./assets";
import { currentDocument, documentStore } from "./documentStore";
import { cellsIn, currentSlide, editorStore, select, selectCells, selectedNodes, selectedTable, selectEdge, selectSlides, setView, type View } from "./editorStore";
import { animationPreview, stopAnimationPreview } from "./animationPreview";
import { t, updateSettings } from "./settings";
import { addSlideToFlow } from "./flowActions";
import { beginFlowGesture, flowHitAt } from "./flowGestures";
import { openChartData } from "./chartActions";
import { endPathEditing, pathTargetAt, pencilGesture, penGesture, penOverlay, pointsGesture, pointsOverlay, startPathEditing, toggleSmoothAt } from "./pathTools";
import { cellsGesture, createGesture, dividerGesture, marqueeGesture, moveGesture, resizeGesture, rotateGesture, type Feedback, type Gesture, type PointerInput } from "./gestures";

const DRAG_THRESHOLD = 3;
const HANDLE_RADIUS = 14;
const HIT_TOLERANCE = 4;
const DIVIDER_REACH = 4;
/** Keeps a flow of few slides from filling the whole canvas. */
const MAX_FLOW_FIT = 0.3;
const FLOW_TEXT = { light: { textColor: "#2B2735", mutedColor: "#8C869B" }, dark: { textColor: "#F2EFFA", mutedColor: "#8F88A3" } };

const inFlow = () => editorStore.getState().view === "flow";

interface ActivePointer { id: number; start: Point; moved: boolean; gesture: Gesture | null; pan: Viewport | null; onClick?: () => void }

const showDetails = () => updateSettings({ rightOpen: true, rightTab: "format" });

export class CanvasController {
  private viewport: Viewport = { x: 0, y: 0, zoom: 1 };
  private size = { width: 1, height: 1 };
  private insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  /** The slide stays centred until the user pans or zooms. */
  private autoFit = true;
  private pointer: ActivePointer | null = null;
  private feedback: Feedback = {};
  private hoverId: string | null = null;
  /** Where the next line of the pen would end. */
  private penPoint: Point | null = null;
  private spaceHeld = false;
  /** The focus was last moved with the keyboard, so the space bar belongs to the focused control. */
  private byKeyboard = false;
  private shownView: View = "slide";
  private flowColors = FLOW_TEXT.light;
  private route: { flow: Flow; ids: ReadonlySet<string> } | null = null;
  private flowNames = "";
  private menuPoint: Point = { x: 0, y: 0 };
  private readonly viewportListeners = new Set<(v: Viewport) => void>();
  private readonly abort = new AbortController();
  private readonly unsubscribe: (() => void)[];

  constructor(private readonly host: HTMLElement, private readonly renderer: SceneRenderer) {
    const { signal } = this.abort;
    host.addEventListener("pointerdown", this.onPointerDown, { signal });
    host.addEventListener("pointermove", this.onPointerMove, { signal });
    host.addEventListener("pointerup", this.onPointerUp, { signal });
    host.addEventListener("pointercancel", () => this.cancelGesture(), { signal });
    host.addEventListener("pointerleave", () => this.setHover(null), { signal });
    host.addEventListener("dblclick", this.onDoubleClick, { signal });
    host.addEventListener("wheel", this.onWheel, { signal, passive: false });
    // Before the panels, whose buttons and tabs would take the space bar for themselves.
    window.addEventListener("keydown", this.onKey, { signal, capture: true });
    window.addEventListener("keyup", this.onKey, { signal, capture: true });
    window.addEventListener("pointerdown", () => (this.byKeyboard = false), { signal, capture: true });
    window.addEventListener("blur", () => this.setSpace(false), { signal });
    this.unsubscribe = [
      documentStore.subscribe(this.sync),
      editorStore.subscribe(this.sync),
      animationPreview.subscribe(({ poses }, before) => {
        renderer.setPoses(poses);
        if ((poses === null) !== (before.poses === null)) this.updateOverlay();
      }),
      onAssetRegistered((info, bytes) => void renderer.loadTexture(info.id, bytes, info.mime)),
    ];
    for (const info of Object.values(currentDocument(documentStore.getState())?.assets ?? {})) {
      const bytes = assetBytes(info.id);
      if (bytes && isImageAsset(info)) void renderer.loadTexture(info.id, bytes, info.mime);
    }
    this.sync();
  }

  dispose(): void {
    this.abort.abort();
    this.unsubscribe.forEach((f) => f());
    this.viewportListeners.clear();
  }

  // Viewport

  resize(width: number, height: number): void {
    this.size = { width, height };
    this.renderer.resize(width, height);
    if (this.autoFit) this.fit();
  }

  setInsets(insets: Insets): void {
    this.insets = insets;
    if (this.autoFit) this.fit();
  }

  fit = (): void => {
    const doc = currentDocument(documentStore.getState());
    if (!doc) return;
    if (inFlow()) {
      const bounds = unionBounds(flowBounds(doc));
      if (bounds) this.setViewport(this.limitZoom(fitRect(bounds, this.size, this.insets)));
      this.autoFit = true;
      return;
    }
    this.setViewport(fitRect({ x: 0, y: 0, ...doc.slideSize }, this.size, this.insets));
    this.autoFit = true;
  };

  private limitZoom(v: Viewport): Viewport {
    if (v.zoom <= MAX_FLOW_FIT) return v;
    const { left, right, top, bottom } = this.insets;
    return zoomAt(v, MAX_FLOW_FIT, { x: (left + this.size.width - right) / 2, y: (top + this.size.height - bottom) / 2 });
  }

  zoomBy = (factor: number, anchor?: Point): void => {
    const { left, right, top, bottom } = this.insets;
    const center = { x: (left + this.size.width - right) / 2, y: (top + this.size.height - bottom) / 2 };
    this.setViewport(zoomAt(this.viewport, this.viewport.zoom * factor, anchor ?? center));
  };

  onViewport(listener: (v: Viewport) => void): () => void {
    this.viewportListeners.add(listener);
    listener(this.viewport);
    return () => this.viewportListeners.delete(listener);
  }

  /** Slide coordinates of a position in the browser window. */
  worldAt(clientX: number, clientY: number): Point {
    return toWorld(this.screenAt(clientX, clientY), this.viewport);
  }

  setDark(dark: boolean): void {
    this.flowColors = dark ? FLOW_TEXT.dark : FLOW_TEXT.light;
    this.sync();
  }

  /** Adds a slide where the context menu was opened. */
  addSlideAtMenu(): void {
    const width = currentDocument(documentStore.getState())?.slideSize.width ?? 0;
    addSlideToFlow({ x: this.menuPoint.x - width / 2, y: this.menuPoint.y }, null);
  }

  /** Where the context menu was opened, in slide coordinates. */
  get menuPosition(): Point {
    return this.menuPoint;
  }

  /** Selects what is below the pointer, for the context menu. */
  selectAt(clientX: number, clientY: number): void {
    const doc = currentDocument(documentStore.getState());
    this.menuPoint = this.worldAt(clientX, clientY);
    if (inFlow() && doc) {
      const target = flowHitAt(doc, this.menuPoint, this.viewport.zoom);
      if (!target) selectSlides([]);
      else if (target.kind === "edge") selectEdge(target.edgeId);
      else if (!editorStore.getState().flowSelection.includes(target.slideId)) selectSlides([target.slideId]);
      return;
    }
    const slide = currentSlide();
    const hit = slide && hitTest(slide, this.worldAt(clientX, clientY), HIT_TOLERANCE / this.viewport.zoom);
    const table = selectedTable();
    if (!hit) select([]);
    else if (table && hit.id === table.id) {
      // Keeps the selected cells when the menu was opened on one of them.
      const at = cellAt(table, this.menuPoint);
      const range = cellsIn(table, editorStore.getState());
      if (!range || at.row < range.top || at.row > range.bottom || at.column < range.left || at.column > range.right) selectCells(table.id, at);
    } else if (!editorStore.getState().selection.includes(hit.id)) {
      const unit = pickUnit(slide.nodes, hit, editorStore.getState().scope);
      select(unit.ids, unit.scope);
    }
  }

  private setViewport(viewport: Viewport): void {
    this.viewport = viewport;
    this.autoFit = false;
    this.renderer.setViewport(viewport);
    editorStore.setState((s) => (s.zoom === viewport.zoom ? s : { zoom: viewport.zoom }));
    for (const listener of this.viewportListeners) listener(viewport);
    this.updateOverlay();
  }

  // Store -> renderer

  private readonly sync = (): void => {
    const doc = currentDocument(documentStore.getState());
    const slide = currentSlide();
    if (!doc || !slide) return;
    const { view } = editorStore.getState();
    if (view !== this.shownView) {
      this.shownView = view;
      this.cancelGesture();
      this.hoverId = null;
      this.fit();
    }
    if (view === "flow") {
      this.syncFlow(doc);
      return;
    }
    const { editing } = editorStore.getState();
    const shown = editing?.cell ? this.withoutCell(slide, editing.nodeId, editing.cell) : slide;
    const composed = composeSlide(doc, shown);
    this.renderer.setScene({ slide: composed, size: doc.slideSize, hiddenNodeId: editing && !editing.cell ? editing.nodeId : null });
    this.requestFonts(textsOf(composed.nodes));
    this.updateOverlay();
    this.updateCursor(null);
  };

  private emptied: { slide: Slide; cell: CellAddress; result: Slide } | null = null;
  /** The text of the edited cell is shown by the field for typing. */
  private withoutCell(slide: Slide, nodeId: string, cell: CellAddress): Slide {
    if (this.emptied?.slide !== slide || this.emptied.cell !== cell)
      this.emptied = {
        slide, cell,
        result: { ...slide, nodes: slide.nodes.map((n) => (n.id === nodeId && n.type === "table" ? changeCells(n, cellRange(n, cell), (c) => ({ ...c, text: "" })) : n)) },
      };
    return this.emptied.result;
  }

  private syncFlow(raw: PlanaDocument): void {
    const doc = composeDocument(raw);
    const { flowSelection, edgeId } = editorStore.getState();
    if (this.route?.flow !== doc.flow) this.route = { flow: doc.flow, ids: new Set(defaultRoute(doc.flow)) };
    this.renderer.setFlow({
      doc, selectedSlides: flowSelection, selectedEdge: edgeId, route: this.route.ids,
      pending: this.feedback.connection?.curve ?? null, target: this.feedback.connection?.target ?? null, ...this.flowColors,
    });
    const names = doc.slideOrder.map((id) => doc.slides[id]?.name).join("");
    if (names !== this.flowNames) {
      this.flowNames = names;
      void document.fonts.load(`600 13px ${cssFontFamily({ fontFamily: "sans" })}`, names).then((fonts) => fonts.length > 0 && this.renderer.redraw());
    }
    this.updateOverlay();
    this.updateCursor(null);
  }

  private requestedFonts = new Set<string>();
  private requestFonts(nodes: Parameters<typeof loadFonts>[0]): void {
    const missing = [...nodes].filter((n) => {
      const key = `${n.style.fontWeight}:${n.style.italic}:${n.style.list}:${n.text}`;
      if (this.requestedFonts.has(key)) return false;
      this.requestedFonts.add(key);
      return true;
    });
    if (missing.length > 0) void loadFonts(missing).then(() => this.renderer.redraw());
  }

  private updateOverlay(): void {
    if (inFlow()) {
      this.renderer.setOverlay({ ...EMPTY_OVERLAY, marquee: this.feedback.marquee ?? null, guides: this.feedback.guides ?? [] });
      return;
    }
    if (animationPreview.getState().poses) {
      this.renderer.setOverlay(EMPTY_OVERLAY);
      return;
    }
    const { drawing } = this.feedback;
    const path = drawing && drawing.length > 1 ? { lines: [polygonPath(drawing, false)], points: [], handles: [] } : (penOverlay(this.pointer ? null : this.penPoint) ?? pointsOverlay());
    if (path) {
      this.renderer.setOverlay({ ...EMPTY_OVERLAY, path });
      return;
    }
    const { editing, selection, scope } = editorStore.getState();
    const nodes = selectedNodes();
    const hover = this.hoverId && !selection.includes(this.hoverId) ? currentSlide()?.nodes.find((n) => n.id === this.hoverId) : undefined;
    const around = hover && pickUnit(currentSlide()?.nodes ?? [], hover, scope).ids;
    const hoverFrame = around ? selectionFrame(currentSlide()?.nodes.filter((n) => around.includes(n.id)) ?? []) : null;
    const table = selectedTable();
    const range = table && cellsIn(table, editorStore.getState());
    const area = table && range && rangeRect(table, range);
    const state: OverlayState = {
      ...EMPTY_OVERLAY,
      outlines: nodes.length > 1 ? nodes : [],
      box: selectionFrame(nodes),
      handles: editing || nodes.every((n) => n.locked) ? [] : this.activeHandles(),
      hover: hoverFrame,
      marquee: this.feedback.marquee ?? null,
      guides: this.feedback.guides ?? [],
      cells: table && area && cornersOf({ ...area, x: area.x + table.x, y: area.y + table.y, rotation: 0 }).map((p) => rotatePoint(p, table.rotation, centerOf(table))),
    };
    this.renderer.setOverlay(state);
  }

  /** Text height follows its content and lines have none, so only the width can be changed. */
  private activeHandles(): readonly Handle[] {
    const nodes = selectedNodes();
    const widthOnly = nodes.length === 1 && (nodes[0]?.type === "text" || (nodes[0]?.type === "shape" && nodes[0].shape === "line"));
    return widthOnly ? ["e", "w"] : HANDLES;
  }

  // Input

  private screenAt(clientX: number, clientY: number): Point {
    const r = this.host.getBoundingClientRect();
    return { x: clientX - r.left, y: clientY - r.top };
  }

  private input(e: MouseEvent): PointerInput {
    return { world: this.worldAt(e.clientX, e.clientY), shift: e.shiftKey, alt: e.altKey, ctrl: e.ctrlKey };
  }

  private handleAt(screen: Point): Handle | "rotate" | null {
    const nodes = selectedNodes();
    const box = selectionFrame(nodes);
    if (!box || nodes.every((n) => n.locked) || editorStore.getState().editing || pointsOverlay()) return null;
    const rotate = rotateHandlePosition(box, this.viewport);
    if (Math.hypot(rotate.x - screen.x, rotate.y - screen.y) <= HANDLE_RADIUS) return "rotate";
    return handleAtPoint(box, toWorld(screen, this.viewport), this.activeHandles(), this.viewport.zoom);
  }

  private readonly onPointerDown = (e: PointerEvent): void => {
    if (this.pointer || e.button === 2) return;
    stopAnimationPreview();
    finishTextEditing();
    this.host.focus({ preventScroll: true });
    this.host.setPointerCapture(e.pointerId);
    const screen = this.screenAt(e.clientX, e.clientY);
    const doc = currentDocument(documentStore.getState());
    // The empty part of the flow canvas moves the view. Shift draws a selection instead.
    const onFlow = inFlow() && !e.shiftKey && doc !== null && !flowHitAt(doc, toWorld(screen, this.viewport), this.viewport.zoom);
    const pan = e.button === 1 || this.spaceHeld || editorStore.getState().tool === "hand" || onFlow;
    this.pointer = {
      id: e.pointerId, start: screen, moved: false,
      pan: pan ? this.viewport : null,
      gesture: pan ? null : this.beginGesture(screen, this.input(e)),
      ...(onFlow && e.button === 0 && { onClick: () => selectSlides([]) }),
    };
    this.setHover(null);
    this.updateCursor(null);
  };

  private beginGesture(screen: Point, input: PointerInput): Gesture | null {
    const doc = currentDocument(documentStore.getState());
    const slide = currentSlide();
    const { tool, selection } = editorStore.getState();
    if (!doc || !slide) return null;
    if (inFlow()) return beginFlowGesture(doc, input, this.viewport.zoom);
    if (tool === "pen") return penGesture(input, this.viewport.zoom);
    if (tool === "pencil") return pencilGesture(input, this.viewport.zoom);
    if (tool !== "select" && tool !== "hand") return createGesture(input, tool, slide, doc.slideSize, this.viewport.zoom);

    const points = pointsGesture(input, this.viewport.zoom);
    if (points) return points;
    // Pressing next to the path ends the editing. The object stays selected.
    if (endPathEditing()) return null;

    const handle = this.handleAt(screen);
    if (handle === "rotate") return rotateGesture(input);
    if (handle) return resizeGesture(input, handle, slide, doc.slideSize, this.viewport.zoom);

    const hit = hitTest(slide, input.world, HIT_TOLERANCE / this.viewport.zoom);
    if (!hit) return marqueeGesture(input);
    const table = selectedTable();
    if (table && hit.id === table.id) {
      const from = editorStore.getState().cells?.from;
      if (input.shift && from && cellsIn(table, editorStore.getState())) return cellsGesture(input, table, from);
      const edit = () => startCellEditing(table.id, cellAt(table, input.world));
      if (!input.shift && !input.alt) {
        const divider = dividerAt(table, input.world, DIVIDER_REACH / this.viewport.zoom);
        return divider ? dividerGesture(input, table, divider.axis, divider.index, edit) : moveGesture(input, slide, doc.slideSize, this.viewport.zoom, edit);
      }
    }
    const unit = pickUnit(slide.nodes, hit, editorStore.getState().scope);
    const wasOnly = selection.length === unit.ids.length && unit.ids.every((id) => selection.includes(id));
    let onClick: (() => void) | undefined;
    if (input.shift) {
      if (selection.includes(hit.id)) onClick = () => select(selection.filter((id) => !unit.ids.includes(id)), unit.scope);
      else select([...selection, ...unit.ids], unit.scope);
    } else if (!selection.includes(hit.id)) {
      select(unit.ids, unit.scope);
    } else if (!wasOnly) {
      onClick = () => select(unit.ids, unit.scope);
    }
    return moveGesture(input, slide, doc.slideSize, this.viewport.zoom, onClick);
  }

  private readonly onPointerMove = (e: PointerEvent): void => {
    const screen = this.screenAt(e.clientX, e.clientY);
    const p = this.pointer;
    if (!p) {
      if (inFlow()) {
        this.updateCursor(screen);
        return;
      }
      if (editorStore.getState().pen) {
        this.penPoint = toWorld(screen, this.viewport);
        this.updateOverlay();
      }
      if (editorStore.getState().tool === "select" && !this.spaceHeld && !animationPreview.getState().poses) {
        const slide = currentSlide();
        const hit = slide && hitTest(slide, toWorld(screen, this.viewport), HIT_TOLERANCE / this.viewport.zoom);
        this.setHover(hit?.id ?? null);
      }
      this.updateCursor(screen);
      return;
    }
    if (p.id !== e.pointerId) return;
    if (!p.moved && Math.hypot(screen.x - p.start.x, screen.y - p.start.y) < DRAG_THRESHOLD) return;
    p.moved = true;
    if (p.pan) this.setViewport({ ...p.pan, x: p.pan.x + screen.x - p.start.x, y: p.pan.y + screen.y - p.start.y });
    else if (p.gesture) {
      this.feedback = p.gesture.move(this.input(e));
      this.refreshFeedback();
    }
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    const p = this.pointer;
    if (p?.id !== e.pointerId) return;
    this.pointer = null;
    this.feedback = {};
    p.gesture?.end(p.moved);
    if (!p.moved) p.onClick?.();
    this.refreshFeedback();
    this.updateCursor(this.screenAt(e.clientX, e.clientY));
  };

  private refreshFeedback(): void {
    if (inFlow()) this.sync();
    else this.updateOverlay();
  }

  /** Returns true when a gesture was in progress. */
  cancelGesture(): boolean {
    const p = this.pointer;
    if (!p) return false;
    this.pointer = null;
    this.feedback = {};
    if (p.moved) p.gesture?.cancel();
    this.refreshFeedback();
    return true;
  }

  private readonly onDoubleClick = (e: MouseEvent): void => {
    if (editorStore.getState().tool !== "select") return;
    const doc = currentDocument(documentStore.getState());
    if (inFlow() && doc) {
      const target = flowHitAt(doc, this.worldAt(e.clientX, e.clientY), this.viewport.zoom);
      if (target?.kind === "slide") setView("slide");
      return;
    }
    if (toggleSmoothAt(this.worldAt(e.clientX, e.clientY), this.viewport.zoom)) return;
    const slide = currentSlide();
    const hit = slide && hitTest(slide, this.worldAt(e.clientX, e.clientY), HIT_TOLERANCE / this.viewport.zoom);
    if (slide && hit) {
      // Text can be edited at once. Anything else is entered one level at a time.
      if (hit.type === "text") {
        select([hit.id], hit.groups);
        startTextEditing(hit);
      } else if (hit.type === "table") {
        if (hit.groups.length > 0) select([hit.id], hit.groups);
        startCellEditing(hit.id, cellAt(hit, this.worldAt(e.clientX, e.clientY)));
      } else if (hit.type === "chart") {
        select([hit.id], hit.groups);
        openChartData(hit.id);
      } else if (hit.type === "path" && !hit.scaleStroke) startPathEditing(hit);
      else if (hit.groups.length > 0) {
        const inner = pickUnit(slide.nodes, hit, hit.groups.slice(0, Math.min(hit.groups.length, editorStore.getState().scope.length + 1)));
        const { selection } = editorStore.getState();
        if (selection.length === 1 && selection[0] === hit.id && inner.ids.length === 1) showDetails();
        else select(inner.ids, inner.scope);
      } else showDetails();
    } else if (doc && slide && !this.handleAt(this.screenAt(e.clientX, e.clientY))) {
      const { x, y } = this.worldAt(e.clientX, e.clientY);
      const text = createText(t("text"), "", { y, height: 0, ...fitTextBox(x, 640, doc.slideSize.width) });
      const lineHeight = text.style.fontSize * text.style.lineHeight;
      startTextEditing({ ...text, y: y - lineHeight / 2 }, true);
    }
  };

  private readonly onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const unit = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
    if (!e.shiftKey) {
      this.zoomBy(Math.exp(-e.deltaY * unit * 0.0022), this.screenAt(e.clientX, e.clientY));
      return;
    }
    this.setViewport({ ...this.viewport, x: this.viewport.x - (e.deltaX || e.deltaY) * unit });
  };

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.key === "Tab") this.byKeyboard = true;
    if (e.code !== "Space" || editorStore.getState().presenting) return;
    const target = e.target instanceof HTMLElement ? e.target : null;
    if (target?.closest("input, textarea, [role=dialog], [role=menu]")) return;
    if (this.byKeyboard && target?.closest("button, [role=slider], [role=tab]")) return;
    e.preventDefault();
    e.stopPropagation();
    this.setSpace(e.type === "keydown");
  };

  private setSpace(held: boolean): void {
    if (this.spaceHeld === held) return;
    this.spaceHeld = held;
    this.updateCursor(null);
  }

  private setHover(id: string | null): void {
    if (this.hoverId === id) return;
    this.hoverId = id;
    this.updateOverlay();
  }

  private updateCursor(screen: Point | null): void {
    const { tool } = editorStore.getState();
    let cursor = "default";
    if (this.spaceHeld || tool === "hand" || this.pointer?.pan) cursor = this.pointer ? "grabbing" : "grab";
    else if (tool === "text") cursor = "text";
    else if (tool !== "select") cursor = "crosshair";
    else if (this.pointer) return;
    else if (inFlow()) {
      const doc = currentDocument(documentStore.getState());
      const kind = screen && doc && flowHitAt(doc, toWorld(screen, this.viewport), this.viewport.zoom)?.kind;
      cursor = kind ? { port: "crosshair", slide: "move", edge: "pointer" }[kind] : "grab";
    }
    else if (screen) {
      const target = pathTargetAt(toWorld(screen, this.viewport), this.viewport.zoom);
      const handle = this.handleAt(screen);
      if (target) cursor = target.kind === "line" ? "copy" : "move";
      else if (handle === "rotate") cursor = "alias";
      else if (handle) cursor = resizeCursor(handle, selectionFrame(selectedNodes())?.rotation ?? 0);
      else {
        const table = selectedTable();
        const divider = table && !table.locked && this.hoverId === table.id && dividerAt(table, toWorld(screen, this.viewport), DIVIDER_REACH / this.viewport.zoom);
        if (divider) cursor = resizeCursor(divider.axis === "row" ? "s" : "e", table.rotation);
        else if (table && this.hoverId === table.id) cursor = "text";
        else if (this.hoverId) cursor = "move";
      }
    }
    this.host.style.cursor = cursor;
  }
}

function resizeCursor(handle: Handle, rotation: number): string {
  const d = handleDirection(handle);
  const angle = toDegrees(Math.atan2(d.y, d.x)) + rotation;
  const index = ((Math.round(angle / 45) % 4) + 4) % 4;
  return ["ew-resize", "nwse-resize", "ns-resize", "nesw-resize"][index] ?? "default";
}
