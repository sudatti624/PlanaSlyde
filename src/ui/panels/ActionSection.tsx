import { ChevronDown } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useState } from "react";
import { updateSelection } from "@/editor/actions";
import { currentDocument, documentStore } from "@/editor/documentStore";
import { readAddress } from "@/engine/links";
import { GO_TARGETS, type NodeAction } from "@/engine/model";
import { useDocument, useSelectedNodes, useSlide, useT } from "../hooks";
import { Button } from "../primitives/Button";
import { Segmented } from "../primitives/Fields";
import { menuContent, menuItem, menuSeparator } from "../primitives/menu";
import { Section } from "./Section";

type Kind = "none" | "url" | "slide" | "toggle";
const kindOf = (a: NodeAction | null): Kind => (a === null ? "none" : a.type === "go" ? "slide" : a.type);
const setAction = (action: NodeAction | null) => updateSelection("hAction", (n) => ({ ...n, action }));

/** What a click on the object does during the presentation. */
export function ActionSection() {
  const t = useT();
  const nodes = useSelectedNodes();
  const [first] = nodes;
  const action = first?.action ?? null;
  const [picked, setPicked] = useState<{ node: string; kind: Kind } | null>(null);
  if (!first) return null;
  const kind = picked?.node === first.id ? picked.kind : kindOf(action);
  const pick = (next: Kind) => {
    // An address or a target is still missing for these. They count as soon as there is one.
    setPicked({ node: first.id, kind: next });
    if (next === "none") setAction(null);
    else if (next === "slide" && kindOf(action) !== "slide") setAction({ type: "go", to: "next" });
  };
  return (
    <Section title={t("action")}>
      <Segmented<Kind> label={t("action")} value={kind} onChange={pick}
        options={(["none", "url", "slide", "toggle"] as const).map((value) => ({ value, label: t(`action.${value}`) }))} />
      {kind === "url" && <Address key={first.id} value={action?.type === "url" ? action.url : ""} />}
      {kind === "slide" && <SlideTarget action={action} />}
      {kind === "toggle" && <ToggleTargets ids={action?.type === "toggle" ? action.nodes : []} own={new Set(nodes.map((n) => n.id))} />}
    </Section>
  );
}

function Address({ value }: { value: string }) {
  const t = useT();
  const [text, setText] = useState(value);
  const [wrong, setWrong] = useState(false);
  const commit = () => {
    const url = readAddress(text);
    setWrong(url === null && text.trim() !== "");
    if (url === null || url === value) return;
    setText(url);
    setAction({ type: "url", url });
  };
  return (
    <div className="grid gap-1.5">
      <input aria-label={t("address")} aria-invalid={wrong} placeholder="https://" value={text} maxLength={2000} spellCheck={false}
        className="h-9 w-full min-w-0 rounded-[10px] bg-field px-3 outline-none select-text focus:ring-2 focus:ring-selection aria-invalid:ring-2 aria-invalid:ring-danger"
        onChange={(e) => {
          setText(e.target.value);
          setWrong(false);
        }}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && commit()} />
      {wrong && <p role="alert" className="text-xs text-danger">{t("addressWrong")}</p>}
    </div>
  );
}

const trigger = "w-full justify-between";

function SlideTarget({ action }: { action: NodeAction | null }) {
  const t = useT();
  const doc = useDocument();
  const label = action?.type === "go" ? t(`go.${action.to}`) : action?.type === "slide" ? (doc?.slides[action.slide]?.name ?? "") : "";
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button variant="soft" className={trigger} aria-label={`${t("action.slide")}: ${label}`}><span className="truncate">{label}</span><ChevronDown aria-hidden /></Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={6} className={`${menuContent} max-h-80 overflow-y-auto`}>
          {GO_TARGETS.map((to) => <DropdownMenu.Item key={to} className={menuItem} onSelect={() => setAction({ type: "go", to })}>{t(`go.${to}`)}</DropdownMenu.Item>)}
          <DropdownMenu.Separator className={menuSeparator} />
          {doc?.slideOrder.map((id, i) => (
            <DropdownMenu.Item key={id} className={menuItem} onSelect={() => setAction({ type: "slide", slide: id })}>
              <span className="w-5 text-right text-ink-soft tabular-nums">{i + 1}</span><span className="max-w-56 truncate">{doc.slides[id]?.name}</span>
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function ToggleTargets({ ids, own }: { ids: readonly string[]; own: ReadonlySet<string> }) {
  const t = useT();
  const slide = useSlide();
  const nodes = slide?.nodes.toReversed() ?? [];
  const chosen = nodes.filter((n) => ids.includes(n.id));
  const toggle = (id: string, on: boolean) => {
    // Several can be chosen without closing the menu, so the current state counts.
    const now = currentDocument(documentStore.getState())?.slides[slide?.id ?? ""]?.nodes;
    const action = now?.find((n) => own.has(n.id))?.action;
    const old = action?.type === "toggle" ? action.nodes.filter((n) => now?.some((x) => x.id === n)) : [];
    const next = on ? [...old, id] : old.filter((x) => x !== id);
    setAction(next.length > 0 ? { type: "toggle", nodes: next } : null);
  };
  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <Button variant="soft" className={trigger} aria-label={t("toggleTargets")}>
            <span className="truncate">{chosen.length > 0 ? chosen.map((n) => n.name).join(", ") : t("toggleChoose")}</span><ChevronDown aria-hidden />
          </Button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align="end" sideOffset={6} className={`${menuContent} max-h-80 overflow-y-auto`}>
            {nodes.map((n) => (
              <DropdownMenu.CheckboxItem key={n.id} className={menuItem} checked={ids.includes(n.id)} onCheckedChange={(on) => toggle(n.id, on)} onSelect={(e) => e.preventDefault()}>
                <span aria-hidden className="grid size-4 shrink-0 place-items-center rounded border border-ink-soft/50"><DropdownMenu.ItemIndicator className="size-2 rounded-[2px] bg-selection" /></span>
                <span className="max-w-56 truncate">{n.name}</span>
              </DropdownMenu.CheckboxItem>
            ))}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <p className="text-xs leading-relaxed text-ink-soft">{t("toggleHint")}</p>
    </>
  );
}
