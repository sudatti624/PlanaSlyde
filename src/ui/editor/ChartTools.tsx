import { ChartArea, ChartBar, ChartColumn, ChartLine, ChartPie, ChevronDown, Donut, Sheet, type LucideIcon } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { changeChart, closeChartData, insertChart, openChartData } from "@/editor/chartActions";
import { isRound } from "@/engine/chart";
import { CHART_KINDS, type ChartKind, type ChartNode } from "@/engine/model";
import type { MessageKey } from "@/i18n/messages";
import { useEditor, useT } from "../hooks";
import { Button } from "../primitives/Button";
import { focusChartData } from "./ChartDataPanel";
import { menuContent, menuItem } from "../primitives/menu";

export const CHART_ICONS: Record<ChartKind, { icon: LucideIcon; label: MessageKey }> = {
  column: { icon: ChartColumn, label: "chartColumn" },
  bar: { icon: ChartBar, label: "chartBar" },
  line: { icon: ChartLine, label: "chartLine" },
  area: { icon: ChartArea, label: "chartArea" },
  pie: { icon: ChartPie, label: "chartPie" },
  donut: { icon: Donut, label: "chartDonut" },
};

/** Slices are told apart by their names, which need the legend and room beside them. */
export const setChartKind = (kind: ChartKind) =>
  changeChart((n) => ({ ...n, kind, ...(isRound(kind) !== isRound(n.kind) && { legend: isRound(kind) ? "right" : "top", labels: isRound(kind) }) }));

function Kinds({ onSelect, onClosed }: { onSelect: (kind: ChartKind) => void; onClosed?: () => void }) {
  const t = useT();
  return (
    <DropdownMenu.Portal>
      <DropdownMenu.Content align="start" sideOffset={6} className={menuContent} onCloseAutoFocus={(e) => { e.preventDefault(); onClosed?.(); }}>
        {CHART_KINDS.map((kind) => {
          const { icon: Icon, label } = CHART_ICONS[kind];
          return <DropdownMenu.Item key={kind} className={menuItem} onSelect={() => onSelect(kind)}><Icon aria-hidden />{t(label)}</DropdownMenu.Item>;
        })}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  );
}

export function InsertChart({ labelClass }: { labelClass: string }) {
  const t = useT();
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button className="px-2.5" aria-label={t("addChart")} title={t("addChart")}><ChartColumn aria-hidden /><span className={labelClass}>{t("chart")}</span></Button>
      </DropdownMenu.Trigger>
      {/* The open menu keeps the focus, so the numbers get it afterwards. */}
      <Kinds onSelect={insertChart} onClosed={focusChartData} />
    </DropdownMenu.Root>
  );
}

export function ChartMenu({ chart, labelClass }: { chart: ChartNode; labelClass: string }) {
  const t = useT();
  const open = useEditor((s) => s.chartDataOpen);
  const { icon: Icon } = CHART_ICONS[chart.kind];
  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <Button className="gap-1 px-2" aria-label={t("chartKind")} title={t("chartKind")}><Icon aria-hidden /><ChevronDown className="!size-3.5 text-ink-soft" aria-hidden /></Button>
        </DropdownMenu.Trigger>
        <Kinds onSelect={setChartKind} />
      </DropdownMenu.Root>
      <Button className="px-2.5" aria-label={t("chartData")} title={t("chartData")} aria-pressed={open} data-active={open} onClick={() => (open ? closeChartData() : openChartData(chart.id))}><Sheet aria-hidden /><span className={labelClass}>{t("chartData")}</span></Button>
    </>
  );
}
