/** What the user can do with charts. */
import { createChart } from "@/engine/chart";
import { DEFAULT_TEXT_STYLE } from "@/engine/factory";
import { inkOn } from "@/engine/layouts";
import type { ChartKind, ChartNode } from "@/engine/model";
import type { MessageKey } from "@/i18n/messages";
import { addNodes, updateNodes } from "./actions";
import { currentDocument, documentStore } from "./documentStore";
import { currentSlide, editorStore, select, selectedNodes } from "./editorStore";
import { t } from "./settings";

export function selectedChart(): ChartNode | null {
  const [node, ...others] = selectedNodes();
  return node?.type === "chart" && others.length === 0 ? node : null;
}

export function changeChart(change: (node: ChartNode) => ChartNode, label: MessageKey = "hStyle", mergeKey: string | null = null): void {
  const node = selectedChart();
  if (node && !node.locked) updateNodes([node.id], label, (n) => (n.type === "chart" ? change(n) : n), mergeKey && `${mergeKey}:${node.id}`);
}

export function openChartData(id: string): void {
  if (editorStore.getState().selection.join() !== id) select([id]);
  editorStore.setState({ chartDataOpen: true });
}
export const closeChartData = () => editorStore.setState({ chartDataOpen: false });

/** Comes with sample values, so that its look can be judged at once. */
export function insertChart(kind: ChartKind): void {
  const size = currentDocument(documentStore.getState())?.slideSize;
  const slide = currentSlide();
  if (!size || !slide) return;
  const { fontFamily, fontWeight, italic, underline } = DEFAULT_TEXT_STYLE;
  const name = (n: number) => t("chartSeriesName", { n });
  const [width, height] = [size.width * 0.6, size.height * 0.6];
  const node = createChart(t("chart"), kind, { x: (size.width - width) / 2, y: size.height * 0.57 - height / 2, width, height }, {
    categories: [1, 2, 3, 4].map((n) => t("chartCategoryName", { n })),
    series: [{ name: name(1), values: [40, 65, 50, 80] }, ...(kind === "pie" || kind === "donut" ? [] : [{ name: name(2), values: [30, 45, 60, 55] }])],
  }, { fontFamily, fontWeight, italic, underline, color: inkOn(slide.background), fontSize: Math.round((Math.min(size.width, size.height) / 1080) * 28) });
  addNodes([node]);
  editorStore.setState({ chartDataOpen: true });
}
