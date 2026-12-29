import { AlignEndHorizontal, AlignEndVertical, AlignCenterHorizontal, AlignCenterVertical, AlignStartHorizontal, AlignStartVertical, ChevronDown, Component as ComponentIcon, RefreshCw } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { showSlide } from "@/editor/editorStore";
import { addField, changeStack, chooseMaster, createMaster, detachInstance, resetInstance, selectedGroup, updateComponent } from "@/editor/reuseActions";
import { countInstances, instanceOf } from "@/engine/components";
import { selectionUnits } from "@/engine/groups";
import { STACK_ALIGNS, type PlanaDocument, type Slide, type Stack } from "@/engine/model";
import { useEditor, useT } from "../hooks";
import { Button } from "../primitives/Button";
import { Row, Segmented, SliderRow } from "../primitives/Fields";
import { menuContent, menuItem, menuSeparator } from "../primitives/menu";
import { Section } from "./Section";

const ALIGN_ICONS = {
  row: { start: AlignStartHorizontal, center: AlignCenterHorizontal, end: AlignEndHorizontal },
  column: { start: AlignStartVertical, center: AlignCenterVertical, end: AlignEndVertical },
};
const ALIGN_LABELS = { row: { start: "alignTop", center: "alignMiddle", end: "alignBottom" }, column: { start: "alignLeft", center: "alignCenter", end: "alignRight" } } as const;

/** Groups can line up their members by themselves. */
export function StackSection({ slide }: { slide: Slide }) {
  const t = useT();
  const ids = useEditor((s) => s.selection);
  const group = selectedGroup(slide.nodes, ids);
  if (group === null && selectionUnits(slide.nodes, ids).length < 2) return null;
  const stack = slide.stacks.find((s) => s.group === group);
  const direction = stack?.direction ?? "none";
  return (
    <Section title={t("stack")}>
      <Segmented<Stack["direction"] | "none">
        label={t("stack")} value={direction} onChange={(v) => changeStack(v === "none" ? null : { direction: v })}
        options={[{ value: "none", label: t("none") }, { value: "row", label: t("stackRow") }, { value: "column", label: t("stackColumn") }]}
      />
      {stack && (
        <>
          <SliderRow label={t("stackGap")} value={stack.gap} max={200} onChange={(gap) => changeStack({ gap }, "gap")} />
          <Row label={t("stackAlign")}>
            <Segmented label={t("stackAlign")} value={stack.align} onChange={(align) => changeStack({ align })}
              options={STACK_ALIGNS.map((value) => {
                const Icon = ALIGN_ICONS[stack.direction][value];
                return { value, label: <Icon aria-hidden />, title: t(ALIGN_LABELS[stack.direction][value]) };
              })} />
          </Row>
          <Row label={t("stackBackdrop")}>
            <Segmented label={t("stackBackdrop")} value={stack.backdrop ? "on" : "off"} onChange={(v) => changeStack({ backdrop: v === "on" })}
              options={[{ value: "off", label: t("none") }, { value: "on", label: t("stackFit") }]} />
          </Row>
          {stack.backdrop && <SliderRow label={t("stackPadding")} value={stack.padding} max={200} onChange={(padding) => changeStack({ padding }, "stack-padding")} />}
        </>
      )}
    </Section>
  );
}

/** What can be done with a use of a component. */
export function InstanceSection({ doc, slide }: { doc: PlanaDocument; slide: Slide }) {
  const t = useT();
  const ids = useEditor((s) => s.selection);
  const instance = instanceOf(doc, slide, ids);
  const component = instance && doc.components[instance.component];
  if (!component) return null;
  return (
    <Section title={t("component")}>
      <p className="flex items-center gap-2 text-ink-soft"><ComponentIcon aria-hidden className="size-4 shrink-0" /><span className="truncate">{component.name}</span></p>
      <Button variant="soft" title={t("updateComponentHint")} onClick={updateComponent}><RefreshCw aria-hidden />{t("updateComponent", { n: Math.max(0, countInstances(doc, component.id) - 1) })}</Button>
      <div className="grid grid-cols-2 gap-1.5">
        <Button variant="soft" onClick={resetInstance}>{t("resetInstance")}</Button>
        <Button variant="soft" onClick={detachInstance}>{t("detachInstance")}</Button>
      </div>
    </Section>
  );
}

/** Which master a slide has, or what can be put on a master. */
export function MasterSection({ doc, slide }: { doc: PlanaDocument; slide: Slide }) {
  const t = useT();
  if (doc.masters.includes(slide.id)) return (
    <Section title={t("masterFields")}>
      <p className="leading-relaxed text-ink-soft">{t("masterFieldsHint")}</p>
      <div className="grid gap-1.5">
        <Button variant="soft" onClick={() => addField("page")}>{t("pageNumber")}</Button>
        <Button variant="soft" onClick={() => addField("pages")}>{t("pageCount")}</Button>
        <Button variant="soft" onClick={() => addField("title")}>{t("titleField")}</Button>
      </div>
    </Section>
  );
  const master = slide.masterId === null ? undefined : doc.slides[slide.masterId];
  return (
    <Section title={t("master")}>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <Button variant="soft" className="justify-between px-2.5" aria-label={t("master")}><span className="truncate">{master?.name ?? t("none")}</span><ChevronDown aria-hidden className="!size-3.5 text-ink-soft" /></Button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align="end" sideOffset={6} className={menuContent} onCloseAutoFocus={(e) => e.preventDefault()}>
            <DropdownMenu.RadioGroup value={slide.masterId ?? ""} onValueChange={(id) => chooseMaster(id || null)}>
              {["", ...doc.masters].map((id) => <DropdownMenu.RadioItem key={id} value={id} className={`${menuItem} data-[state=checked]:bg-active`}>{id ? doc.slides[id]?.name : t("none")}</DropdownMenu.RadioItem>)}
            </DropdownMenu.RadioGroup>
            <DropdownMenu.Separator className={menuSeparator} />
            <DropdownMenu.Item className={menuItem} onSelect={createMaster}>{t("newMaster")}</DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      {master && (
        <>
          <Segmented label={t("background")} value={slide.masterBackground ? "master" : "own"} onChange={(v) => chooseMaster(master.id, v === "master")}
            options={[{ value: "master", label: t("masterBackground") }, { value: "own", label: t("ownBackground") }]} />
          <Button variant="soft" onClick={() => showSlide(master.id)}>{t("editMaster")}</Button>
        </>
      )}
    </Section>
  );
}
