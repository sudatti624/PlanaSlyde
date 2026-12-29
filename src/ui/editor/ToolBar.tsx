import { styleLetters } from "@/engine/richText";
import {
  AlignCenter, AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalSpaceAround, AlignLeft, AlignRight,
  AlignStartHorizontal, AlignStartVertical, AlignVerticalSpaceAround, ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, Baseline, Blend, Bold, ChevronDown, Crop,
  Group, Highlighter, Image, Italic, Layers2, List, ListIndentDecrease, ListIndentIncrease, ListOrdered, Minus, MousePointer2, PaintBucket, PenTool, Pencil, Plus, Redo2, SlidersHorizontal, Smile, Sparkles, Spline, SquareRoundCorner, Type, Underline, Undo2, Ungroup, Waypoints, type LucideIcon,
} from "lucide-react";
import { DropdownMenu, Popover } from "radix-ui";
import { useRef } from "react";
import { keyOf } from "@/editor/commands";
import { addSlide, alignSelection, distributeSelection, groupSelection, insertFiles, isBold, pickFiles, restackSelection, shiftList, styleText, toggleText, ungroupSelection, updateSelection } from "@/editor/actions";
import { redoChange, sealHistory, undoChange } from "@/editor/documentStore";
import { cellsIn, editorStore, textStyleOf, type Tool } from "@/editor/editorStore";
import { editPoints, endPathEditing, finishPen } from "@/editor/pathTools";
import { openCrop } from "@/editor/pictureActions";
import { updateSettings, type RightTab } from "@/editor/settings";
import type { Alignment, StackMove } from "@/engine/commands";
import { styleChart } from "@/engine/chart";
import { styleCells } from "@/engine/table";
import { canGroup, canUngroup, selectionUnits } from "@/engine/groups";
import { IMAGE_MIME_TYPES, MEDIA_MIME_TYPES, SHAPE_KINDS, type ListType, type SceneNode, type ShapeKind, type TableNode, type TextNode, type TextStyle } from "@/engine/model";
import type { MessageKey } from "@/i18n/messages";
import { useDocumentState, useEditor, useSelectedNodes, useSettings, useSlide, useT } from "../hooks";
import { Button, IconButton } from "../primitives/Button";
import { NumberInput } from "../primitives/Fields";
import { menuContent, menuItem, menuSeparator, menuShortcut } from "../primitives/menu";
import { Tip } from "../primitives/Tip";
import { Corners, hasCorners, type CornerNode } from "../panels/Corners";
import { MARKERS, setTextBackground, ShadowPresets } from "../panels/Effects";
import { ChartMenu, InsertChart } from "./ChartTools";
import { FontPicker } from "./FontPicker";
import { CellFillButton, InsertTable, TableMenu } from "./TableTools";
import { LayoutMenu } from "./LayoutMenu";
import { SHAPE_TOOLS } from "./tools";

const SIZES = [12, 16, 20, 24, 28, 32, 36, 40, 48, 56, 64, 72, 80, 96, 112, 128, 144, 160, 192, 224, 256, 320, 400, 500, 640, 800, 1000, 1400, 2000];
const COLORS = ["#202020", "#625D72", "#FFFFFF", "#DDD2FA", "#BCEBFA", "#E7BCF7", "#8068F5", "#3B2F66", "#FF5798", "#FFDE45", "#2BB3A3", "#2F6FED"];
const ALIGNMENTS: [Alignment, LucideIcon, MessageKey][] = [
  ["left", AlignStartVertical, "alignLeft"],
  ["center", AlignCenterVertical, "alignCenter"],
  ["right", AlignEndVertical, "alignRight"],
  ["top", AlignStartHorizontal, "alignTop"],
  ["middle", AlignCenterHorizontal, "alignMiddle"],
  ["bottom", AlignEndHorizontal, "alignBottom"],
];
const ORDER: [StackMove, LucideIcon, "toFront" | "forward" | "backward" | "toBack"][] = [
  ["front", ArrowUpToLine, "toFront"],
  ["forward", ArrowUp, "forward"],
  ["backward", ArrowDown, "backward"],
  ["back", ArrowDownToLine, "toBack"],
];

const setTool = (tool: Tool) => {
  finishPen();
  editorStore.setState({ tool });
};
const isShape = (tool: Tool): tool is ShapeKind => (SHAPE_KINDS as readonly string[]).includes(tool);

/** Every text goes to its own next size. The cells of a table get the same one. */
const resizeText = (up: boolean) =>
  updateSelection("hStyle", (n) => {
    const state = editorStore.getState();
    const style = textStyleOf(n, state);
    if (!style) return n;
    const fontSize = up ? SIZES.find((s) => s > style.fontSize + 0.01) : SIZES.findLast((s) => s < style.fontSize - 0.01);
    if (fontSize === undefined) return n;
    if (n.type === "table") return styleCells(n, cellsIn(n, state), { fontSize });
    if (n.type === "chart") return styleChart(n, { fontSize });
    return n.type === "text" ? { ...n, style: { ...n.style, fontSize } } : n;
  });

function colorOf(n: SceneNode): string | null {
  if (n.type === "text" || n.type === "table" || n.type === "chart") return textStyleOf(n, editorStore.getState())?.color ?? null;
  if (n.type === "image" || n.type === "video") return null;
  if (n.type === "audio") return n.color;
  if (n.type === "path" ? !n.fill : n.shape === "line") return n.stroke?.color ?? null;
  return n.fill?.type === "solid" ? n.fill.color : (n.fill?.stops[0]?.color ?? "#FFFFFF");
}
const setColor = (color: string) =>
  editorStore.getState().editing ? styleText({ color }) : updateSelection("hStyle", (n) => {
    if (n.type === "text") return styleLetters(n, { color });
    if (n.type === "table") return styleCells(n, cellsIn(n, editorStore.getState()), { color });
    if (n.type === "chart") return styleChart(n, { color });
    if (n.type === "image" || n.type === "video") return n;
    if (n.type === "audio") return { ...n, color };
    if (n.type === "path" ? !n.fill : n.shape === "line") return { ...n, stroke: { opacity: 1, width: 6, ...n.stroke, color } };
    return { ...n, fill: { type: "solid", color, opacity: n.fill?.opacity ?? 1 } };
  }, "bar-color");

const Divider = () => <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-line" />;
/** Names next to the icons, as long as the window has room for them. */
const wide = "max-[1440px]:hidden";
/** Everyone knows the pictures for these. */
const widest = "max-[1640px]:hidden";
/** The panel and the keyboard offer these as well, so they are the first to go. */
const roomy = "max-[1270px]:hidden";
/** The field between them can be changed with the arrow keys. */
const spare = "max-[1140px]:hidden";

function Insert() {
  const t = useT();
  const tool = useEditor((s) => s.tool);
  const files = useRef<HTMLInputElement>(null);
  const drawing = isShape(tool) || tool === "pen" || tool === "pencil";
  const ShapeIcon = tool === "pen" ? PenTool : tool === "pencil" ? Pencil : SHAPE_TOOLS[isShape(tool) ? tool : "rectangle"].icon;
  return (
    <>
      <IconButton icon={MousePointer2} label={t("toolSelect")} command="tool.select" active={tool === "select"} onClick={() => setTool("select")} />
      <Tip label={t("toolText")} command="tool.text">
        <Button className="px-2.5" aria-label={t("toolText")} aria-pressed={tool === "text"} data-active={tool === "text"} onClick={() => setTool("text")}><Type aria-hidden /><span className={widest}>{t("toolText")}</span></Button>
      </Tip>
      <Tip label={t("toolMediaHint")}>
        <Button className="px-2.5" aria-label={t("toolMedia")} onClick={() => pickFiles() || files.current?.click()}><Image aria-hidden /><span className={widest}>{t("toolMedia")}</span></Button>
      </Tip>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <Button className="gap-1.5 px-2.5" aria-label={t("toolShape")} title={t("toolShape")} data-active={drawing}><ShapeIcon aria-hidden /><span className={widest}>{t("toolShape")}</span><ChevronDown className="!size-3.5 text-ink-soft" aria-hidden /></Button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align="start" sideOffset={6} className={menuContent} onCloseAutoFocus={(e) => e.preventDefault()}>
            {SHAPE_KINDS.map((kind) => {
              const { icon: Icon, label } = SHAPE_TOOLS[kind];
              return <DropdownMenu.Item key={kind} className={menuItem} onSelect={() => setTool(kind)}><Icon aria-hidden />{t(label)}<span className={menuShortcut}>{keyOf(`tool.${kind}`)}</span></DropdownMenu.Item>;
            })}
            <DropdownMenu.Separator className={menuSeparator} />
            <DropdownMenu.Item className={menuItem} onSelect={() => setTool("pen")}><PenTool aria-hidden />{t("pen")}<span className={menuShortcut}>{keyOf("tool.pen")}</span></DropdownMenu.Item>
            <DropdownMenu.Item className={menuItem} onSelect={() => setTool("pencil")}><Pencil aria-hidden />{t("pencil")}<span className={menuShortcut}>{keyOf("tool.pencil")}</span></DropdownMenu.Item>
            <DropdownMenu.Separator className={menuSeparator} />
            <DropdownMenu.Item className={menuItem} onSelect={() => editorStore.setState({ iconsOpen: true })}><Smile aria-hidden />{t("icons")}</DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <InsertTable labelClass={widest} />
      <InsertChart labelClass={widest} />
      <input
        ref={files}
        type="file"
        multiple
        hidden
        accept={[...IMAGE_MIME_TYPES, ...MEDIA_MIME_TYPES, ".svg", ".m4a", ".mov"].join()}
        onChange={(e) => {
          void insertFiles([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
    </>
  );
}

function ColorButton({ color, icon: Icon }: { color: string; icon: LucideIcon }) {
  const t = useT();
  return (
    <Popover.Root onOpenChange={sealHistory}>
      <Popover.Trigger asChild>
        <Button size="icon" className="flex-col gap-0.5" aria-label={t("color")} title={t("color")}>
          <Icon aria-hidden className="!size-4" />
          <span aria-hidden className="h-1 w-5 rounded-full outline outline-line" style={{ background: color }} />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content sideOffset={6} className={`${menuContent} p-3`} onCloseAutoFocus={(e) => e.preventDefault()}>
          <div className="grid grid-cols-6 gap-2">
            {COLORS.map((c) => (
              <Popover.Close key={c} aria-label={c} aria-pressed={c === color} onClick={() => setColor(c)}
                className="size-8 rounded-full border border-line transition-transform hover:scale-110 aria-pressed:ring-2 aria-pressed:ring-selection aria-pressed:ring-offset-2" style={{ background: c }} />
            ))}
          </div>
          <label className="relative mt-3 flex h-9 items-center justify-center rounded-control bg-field transition-colors hover:bg-hover">
            {t("customColor")}
            <input type="color" aria-label={t("customColor")} value={color.toLowerCase()} onChange={(e) => setColor(e.target.value.toUpperCase())} className="absolute inset-0 size-full cursor-pointer opacity-0" />
          </label>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function CornerButton({ node }: { node: CornerNode }) {
  const t = useT();
  return (
    <Popover.Root onOpenChange={sealHistory}>
      <Popover.Trigger asChild>
        <Button className="px-2.5" aria-label={t("cornerRadius")} title={t("cornerRadius")}><SquareRoundCorner aria-hidden /><span className={wide}>{t("cornerRadius")}</span></Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={6} className={`${menuContent} grid w-72 gap-3 p-3`} onCloseAutoFocus={(e) => e.preventDefault()}><Corners node={node} /></Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function MarkerButton({ color }: { color: string | null }) {
  const t = useT();
  return (
    <Popover.Root onOpenChange={sealHistory}>
      <Popover.Trigger asChild>
        <Button size="icon" className="flex-col gap-0.5" aria-label={t("textBackground")} title={t("textBackground")}>
          <Highlighter aria-hidden className="!size-4" />
          <span aria-hidden className="h-1 w-5 rounded-full outline outline-line" style={{ background: color ?? "transparent" }} />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content sideOffset={6} className={`${menuContent} p-3`} onCloseAutoFocus={(e) => e.preventDefault()}>
          <div className="grid grid-cols-6 gap-2">
            {MARKERS.map((c) => (
              <Popover.Close key={c} aria-label={c} aria-pressed={c === color} onClick={() => setTextBackground({ color: c })}
                className="size-8 rounded-full border border-line transition-transform hover:scale-110 aria-pressed:ring-2 aria-pressed:ring-selection aria-pressed:ring-offset-2" style={{ background: c }} />
            ))}
          </div>
          <Popover.Close onClick={() => setTextBackground(null)} className="mt-3 h-9 w-full rounded-control bg-field transition-colors hover:bg-hover">{t("none")}</Popover.Close>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function ShadowButton({ node }: { node: SceneNode }) {
  const t = useT();
  const lettered = node.type === "text" || node.type === "table" || node.type === "chart";
  return (
    <Popover.Root onOpenChange={sealHistory}>
      <Popover.Trigger asChild>
        <Button className={`px-2.5 ${lettered && node.type !== "text" ? spare : ""}`} aria-label={t("shadow")} title={t("shadow")}><Blend aria-hidden />{!lettered && <span className={wide}>{t("shadow")}</span>}</Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={6} className={`${menuContent} w-72 p-3`} onCloseAutoFocus={(e) => e.preventDefault()}><ShadowPresets node={node} /></Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

const TEXT_ALIGN = [["left", AlignLeft, "alignLeft"], ["center", AlignCenter, "alignCenter"], ["right", AlignRight, "alignRight"]] as const;

function AlignMenu({ value }: { value: TextNode["style"]["align"] }) {
  const t = useT();
  const Icon = TEXT_ALIGN.find(([id]) => id === value)?.[1] ?? AlignLeft;
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button className="gap-1 px-2" aria-label={t("textAlign")} title={t("textAlign")}><Icon aria-hidden /><ChevronDown className="!size-3.5 text-ink-soft" aria-hidden /></Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" sideOffset={6} className={menuContent} onCloseAutoFocus={(e) => e.preventDefault()}>
          <DropdownMenu.RadioGroup value={value} onValueChange={(align) => styleText({ align: align as typeof value })}>
            {TEXT_ALIGN.map(([id, Item, label]) => <DropdownMenu.RadioItem key={id} value={id} className={`${menuItem} data-[state=checked]:bg-active`}><Item aria-hidden />{t(label)}</DropdownMenu.RadioItem>)}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

const LISTS = [["none", Minus, "none"], ["bullet", List, "listBullet"], ["number", ListOrdered, "listNumber"]] as const;

function ListMenu({ value, canShift }: { value: ListType; canShift: boolean }) {
  const t = useT();
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button className={`gap-1 px-2 ${roomy}`} aria-label={t("list")} title={t("list")} data-active={value !== "none"}>{value === "number" ? <ListOrdered aria-hidden /> : <List aria-hidden />}<ChevronDown className="!size-3.5 text-ink-soft" aria-hidden /></Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" sideOffset={6} className={menuContent} onCloseAutoFocus={(e) => e.preventDefault()}>
          <DropdownMenu.RadioGroup value={value} onValueChange={(list) => styleText({ list: list as ListType })}>
            {LISTS.map(([id, Item, label]) => <DropdownMenu.RadioItem key={id} value={id} className={`${menuItem} data-[state=checked]:bg-active`}><Item aria-hidden />{t(label)}</DropdownMenu.RadioItem>)}
          </DropdownMenu.RadioGroup>
          {canShift && value !== "none" && (
            <>
              <DropdownMenu.Separator className="my-1 h-px bg-line" />
              <DropdownMenu.Item className={menuItem} onSelect={() => shiftList(1)}><ListIndentIncrease aria-hidden />{t("listIn")}</DropdownMenu.Item>
              <DropdownMenu.Item className={menuItem} onSelect={() => shiftList(-1)}><ListIndentDecrease aria-hidden />{t("listOut")}</DropdownMenu.Item>
            </>
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function ArrangeMenu({ ids }: { ids: string[] }) {
  const t = useT();
  const slide = useSlide();
  if (!slide) return null;
  const grid = "grid size-9 place-items-center rounded-control outline-none data-[highlighted]:bg-hover [&_svg]:size-[17px] [&_svg]:stroke-[1.75]";
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button className="gap-1.5 px-2.5" aria-label={t("arrangeMenu")} title={t("arrangeMenu")}><Layers2 aria-hidden /><span className={wide}>{t("arrangeMenu")}</span><ChevronDown className="!size-3.5 text-ink-soft" aria-hidden /></Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" sideOffset={6} className={menuContent}>
          <DropdownMenu.Label className="px-2.5 pt-1 pb-0.5 text-xs text-ink-soft">{t("arrange")}</DropdownMenu.Label>
          <div className="grid grid-cols-6">
            {ALIGNMENTS.map(([id, Icon, label]) => <DropdownMenu.Item key={id} className={grid} aria-label={t(label)} title={t(label)} onSelect={() => alignSelection(id)}><Icon aria-hidden /></DropdownMenu.Item>)}
          </div>
          {selectionUnits(slide.nodes, ids).length > 2 && (
            <>
              <DropdownMenu.Item className={menuItem} onSelect={() => distributeSelection("x")}><AlignHorizontalSpaceAround aria-hidden />{t("distributeX")}</DropdownMenu.Item>
              <DropdownMenu.Item className={menuItem} onSelect={() => distributeSelection("y")}><AlignVerticalSpaceAround aria-hidden />{t("distributeY")}</DropdownMenu.Item>
            </>
          )}
          <DropdownMenu.Separator className={menuSeparator} />
          {ORDER.map(([id, Icon, label]) => <DropdownMenu.Item key={id} className={menuItem} onSelect={() => restackSelection(id)}><Icon aria-hidden />{t(label)}<span className={menuShortcut}>{keyOf(label)}</span></DropdownMenu.Item>)}
          {(canGroup(slide.nodes, ids) || canUngroup(slide.nodes, ids)) && <DropdownMenu.Separator className={menuSeparator} />}
          {canGroup(slide.nodes, ids) && <DropdownMenu.Item className={menuItem} onSelect={groupSelection}><Group aria-hidden />{t("group")}<span className={menuShortcut}>{keyOf("group")}</span></DropdownMenu.Item>}
          {canUngroup(slide.nodes, ids) && <DropdownMenu.Item className={menuItem} onSelect={ungroupSelection}><Ungroup aria-hidden />{t("ungroup")}<span className={menuShortcut}>{keyOf("ungroup")}</span></DropdownMenu.Item>}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** What can be done with the selection. Always in the same place, so that the hand learns it. */
function SelectionTools() {
  const t = useT();
  const pathEdit = useEditor((s) => s.pathEdit);
  const nodes = useSelectedNodes();
  const cells = useEditor((s) => s.cells);
  const selection = useEditor((s) => s.selection);
  if (nodes.length === 0)
    return <Button className="px-2.5" onClick={() => updateSettings({ rightTab: "format", rightOpen: true })}>{t("background")}</Button>;
  if (nodes.some((n) => n.locked)) return null;
  const [first] = nodes;
  const style: TextStyle | null = first && nodes.every((n) => n.type === "text" || n.type === "table" || n.type === "chart") ? textStyleOf(first, { cells, selection }) : null;
  const text = nodes.every((n) => n.type === "text") ? (first as TextNode) : null;
  const table = nodes.length === 1 && first?.type === "table" ? (first satisfies TableNode) : null;
  const chart = nodes.length === 1 && first?.type === "chart" ? first : null;
  const flowing = style && nodes.every((n) => n.type !== "chart");
  const editsPoints = pathEdit !== null && pathEdit.nodeId === first?.id;
  const color = nodes.map(colorOf).find((c) => c !== null) ?? null;
  return (
    <div role="group" aria-label={t("selectionBar")} className="flex items-center gap-0.5">
      {table && <TableMenu table={table} />}
      {chart && <ChartMenu chart={chart} labelClass={wide} />}
      <div className="contents" data-text-tools>
      {style && (
        <>
          <FontPicker value={style.fontFamily} onChange={(fontFamily) => styleText({ fontFamily })} />
          <IconButton size="small" className={spare} icon={Minus} label={t("fontSmaller")} onClick={() => resizeText(false)} />
          <NumberInput label={t("fontSize")} value={style.fontSize} min={1} max={2000} className="w-14 flex-none [&_input]:px-1 [&_input]:text-center" onChange={(fontSize) => styleText({ fontSize }, "size")} />
          <IconButton size="small" className={spare} icon={Plus} label={t("fontLarger")} onClick={() => resizeText(true)} />
          <IconButton icon={Bold} label={t("toggleBold")} command="bold" active={isBold(style)} onClick={() => toggleText("bold")} />
          <IconButton className={roomy} icon={Italic} label={t("toggleItalic")} command="italic" active={style.italic} onClick={() => toggleText("italic")} />
          <IconButton className={roomy} icon={Underline} label={t("toggleUnderline")} command="underline" active={style.underline} onClick={() => toggleText("underline")} />
        </>
      )}
      {style && color && <ColorButton color={color} icon={Baseline} />}
      {text && <MarkerButton color={text.style.background?.color ?? null} />}
      {flowing && <AlignMenu value={style.align} />}
      {flowing && <ListMenu value={style.list} canShift={text !== undefined && text !== null} />}
      </div>
      {nodes.length === 1 && (first?.type === "image" || first?.type === "video") && <Button className="px-2.5" aria-label={t("crop")} title={t("crop")} onClick={openCrop}><Crop aria-hidden /><span className={wide}>{t("crop")}</span></Button>}
      {nodes.length === 1 && first?.type === "path" && <Button className="px-2.5" aria-label={t("editPoints")} title={t("editPoints")} aria-pressed={editsPoints} data-active={editsPoints} onClick={() => (editsPoints ? endPathEditing() : editPoints())}><Spline aria-hidden /><span className={wide}>{t("editPoints")}</span></Button>}
      {!style && color && <ColorButton color={color} icon={PaintBucket} />}
      {table && <CellFillButton table={table} />}
      {nodes.every(hasCorners) && nodes[0] && <CornerButton node={nodes[0] as CornerNode} />}
      {nodes[0] && <ShadowButton node={nodes[0]} />}
      <ArrangeMenu ids={nodes.map((n) => n.id)} />
    </div>
  );
}

function PanelButton({ tab, icon: Icon, label }: { tab: RightTab; icon: LucideIcon; label: string }) {
  const open = useSettings((s) => s.rightOpen && s.rightTab === tab);
  return <Button className="px-2.5" aria-label={label} title={label} aria-pressed={open} data-active={open} onClick={() => updateSettings({ rightOpen: !open, rightTab: tab })}><Icon aria-hidden /><span className={wide}>{label}</span></Button>;
}

/** The one row of tools. Exact settings open on the right only when asked for. */
export function ToolBar() {
  const t = useT();
  const flow = useEditor((s) => s.view === "flow");
  const flowOpen = useSettings((s) => s.flowOpen);
  const undoLabel = useDocumentState((s) => s.history?.past.at(-1)?.label);
  const redoLabel = useDocumentState((s) => s.history?.future[0]?.label);
  const describe = (action: string, label: string | undefined) => (label ? `${action}: ${t(label as MessageKey)}` : action);
  return (
    <div role="toolbar" aria-label={t("tools")} className="flex h-12 shrink-0 items-center gap-0.5 rounded-[16px] border border-line bg-panel px-1.5">
      <Tip label={t("addSlide")}><Button className="px-2.5" aria-label={t("addSlide")} onClick={() => addSlide()}><Plus aria-hidden /><span className="max-[1140px]:hidden">{t("slide")}</span></Button></Tip>
      <LayoutMenu />
      <Divider />
      <IconButton icon={Undo2} label={describe(t("undo"), undoLabel)} command="undo" disabled={!undoLabel} onClick={undoChange} />
      <IconButton icon={Redo2} label={describe(t("redo"), redoLabel)} command="redo" disabled={!redoLabel} onClick={redoChange} />
      {!flow && <><Divider /><Insert /><Divider /><SelectionTools /></>}
      <div className="ml-auto flex items-center gap-0.5">
        {flow
          ? <Button className="px-2.5" aria-pressed={flowOpen} data-active={flowOpen} onClick={() => updateSettings({ flowOpen: !flowOpen })}><Waypoints aria-hidden />{t("connections")}</Button>
          : <><PanelButton tab="format" icon={SlidersHorizontal} label={t("format")} /><PanelButton tab="motion" icon={Sparkles} label={t("motion")} /></>}
      </div>
    </div>
  );
}
