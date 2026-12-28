import { ChevronUp, Image } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useRef, useState } from "react";
import { insertImages } from "@/editor/actions";
import { editorStore, type Tool } from "@/editor/editorStore";
import { shortcutOf } from "@/editor/shortcuts";
import { IMAGE_MIME_TYPES, SHAPE_KINDS, type ShapeKind } from "@/engine/model";
import { useEditor, useT } from "../hooks";
import { Button, IconButton } from "../primitives/Button";
import { menuContent, menuItem, menuShortcut } from "../primitives/menu";
import { BASIC_TOOLS, SHAPE_TOOLS } from "./tools";

const setTool = (tool: Tool) => editorStore.setState({ tool });
const isShape = (tool: Tool): tool is ShapeKind => (SHAPE_KINDS as readonly string[]).includes(tool);

export function ToolBar() {
  const t = useT();
  const tool = useEditor((s) => s.tool);
  const flow = useEditor((s) => s.view === "flow");
  const [lastShape, setLastShape] = useState<ShapeKind>("rectangle");
  const fileInput = useRef<HTMLInputElement>(null);
  const shape = isShape(tool) ? tool : lastShape;
  const chooseShape = (kind: ShapeKind) => {
    setLastShape(kind);
    setTool(kind);
  };
  return (
    <div role="toolbar" className="glass pointer-events-auto flex items-center gap-1 rounded-[18px] p-1.5">
      {BASIC_TOOLS.filter((b) => !flow || b.tool === "select" || b.tool === "hand").map((b) => (
        <IconButton key={b.tool} side="top" icon={b.icon} label={t(b.label)} shortcut={shortcutOf(b.tool)} active={tool === b.tool} onClick={() => setTool(b.tool)} />
      ))}
      {!flow && <><div className="flex items-center">
        <IconButton side="top" icon={SHAPE_TOOLS[shape].icon} label={t(SHAPE_TOOLS[shape].label)} shortcut={shortcutOf(shape)} active={isShape(tool)} onClick={() => chooseShape(shape)} />
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <Button size="small" className="-ml-1 w-5" aria-label={t("toolShape")}><ChevronUp className="!size-3.5" aria-hidden /></Button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content side="top" sideOffset={12} className={menuContent} onCloseAutoFocus={(e) => e.preventDefault()}>
              {SHAPE_KINDS.map((kind) => {
                const { icon: Icon, label } = SHAPE_TOOLS[kind];
                return (
                  <DropdownMenu.Item key={kind} className={menuItem} onSelect={() => chooseShape(kind)}>
                    <Icon aria-hidden />{t(label)}<span className={menuShortcut}>{shortcutOf(kind)}</span>
                  </DropdownMenu.Item>
                );
              })}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>
      <IconButton side="top" icon={Image} label={t("toolImage")} onClick={() => fileInput.current?.click()} />
      <input
        ref={fileInput}
        type="file"
        multiple
        hidden
        accept={IMAGE_MIME_TYPES.join()}
        onChange={(e) => {
          void insertImages([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      /></>}
    </div>
  );
}
