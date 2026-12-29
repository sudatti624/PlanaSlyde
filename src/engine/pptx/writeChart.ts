/** Charts and the workbooks that hold their numbers. */
import { chartColor, chartGrid, isRound } from "../chart";
import type { ChartNode } from "../model";
import { escapeXml, xml, xmlFile } from "./xml";
import { storeZip } from "./zip";

const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
export const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const REL = "http://schemas.openxmlformats.org/package/2006/relationships";
const TYPES = "http://schemas.openxmlformats.org/package/2006/content-types";

const column = (n: number): string => (n < 26 ? "" : column(Math.floor(n / 26) - 1)) + String.fromCharCode(65 + (n % 26));
const val = (name: string, value: string | number) => xml(`c:${name}`, { val: value });
const fill = (color: string) => xml("a:solidFill", {}, xml("a:srgbClr", { val: color.slice(1) }));

/** `points`: hundredths of a point for one pixel. */
export function writeChart(n: ChartNode, points: number, font: string): string {
  const round = isRound(n.kind);
  const last = n.categories.length + 1;
  const cache = (values: readonly (string | number | null)[], type: "str" | "num") =>
    xml(`c:${type}Cache`, {}, type === "num" && xml("c:formatCode", {}, "General"), val("ptCount", values.length), ...values.map((v, i) => v !== null && xml("c:pt", { idx: i }, `<c:v>${type === "num" ? v : escapeXml(String(v))}</c:v>`)));
  const text = xml("c:txPr", {}, "<a:bodyPr/><a:lstStyle/>", xml("a:p", {}, xml("a:pPr", {}, xml("a:defRPr", { sz: Math.round(Math.min(400_000, Math.max(100, n.style.fontSize * points))), b: n.style.fontWeight >= 600 ? 1 : 0 }, fill(n.style.color), xml("a:latin", { typeface: font }), xml("a:ea", { typeface: font }))), '<a:endParaRPr lang="ja-JP"/>'));
  const labels = xml("c:dLbls", {}, val("showLegendKey", 0), val("showVal", n.labels ? 1 : 0), val("showCatName", 0), val("showSerName", 0), val("showPercent", 0), val("showBubbleSize", 0), round && val("showLeaderLines", 0));
  const series = (round ? n.series.slice(0, 1) : n.series).map((s, i) => {
    const color = chartColor(n, i);
    const look = round ? "" : n.kind === "line" ? xml("c:spPr", {}, xml("a:ln", { w: 28_575, cap: "rnd" }, fill(color), "<a:round/>")) : xml("c:spPr", {}, fill(color));
    const c = column(i + 1);
    return xml("c:ser", {}, val("idx", i), val("order", i), xml("c:tx", {}, xml("c:strRef", {}, `<c:f>Sheet1!$${c}$1</c:f>`, cache([s.name], "str"))), look,
      n.kind === "line" && xml("c:marker", {}, val("symbol", "none")),
      (n.kind === "column" || n.kind === "bar") && val("invertIfNegative", 0),
      ...(round ? n.categories.map((_, k) => xml("c:dPt", {}, val("idx", k), val("bubble3D", 0), xml("c:spPr", {}, fill(chartColor(n, k)), xml("a:ln", { w: 19_050 }, fill("#FFFFFF"))))) : []),
      labels,
      xml("c:cat", {}, xml("c:strRef", {}, `<c:f>Sheet1!$A$2:$A$${last}</c:f>`, cache(n.categories, "str"))),
      xml("c:val", {}, xml("c:numRef", {}, `<c:f>Sheet1!$${c}$2:$${c}$${last}</c:f>`, cache(s.values, "num"))),
      n.kind === "line" && val("smooth", 0));
  });
  const bars = n.kind === "column" || n.kind === "bar";
  const axes = [val("axId", 111_111_111), val("axId", 222_222_222)];
  const plot = round
    ? xml(`c:${n.kind === "pie" ? "pie" : "doughnut"}Chart`, {}, val("varyColors", 1), ...series, val("firstSliceAng", 0), n.kind === "donut" && val("holeSize", 60))
    : bars
      ? xml("c:barChart", {}, val("barDir", n.kind === "bar" ? "bar" : "col"), val("grouping", n.stacked ? "stacked" : "clustered"), val("varyColors", 0), ...series, val("gapWidth", 60), n.stacked && val("overlap", 100), ...axes)
      : xml(`c:${n.kind}Chart`, {}, val("grouping", n.stacked ? "stacked" : "standard"), val("varyColors", 0), ...series, n.kind === "line" && val("marker", 1), ...axes);
  const line = (color: string) => xml("c:spPr", {}, xml("a:ln", { w: 9525 }, fill(color)));
  const horizontal = n.kind === "bar";
  const axis = round ? [] : [
    xml("c:catAx", {}, val("axId", 111_111_111), xml("c:scaling", {}, val("orientation", horizontal ? "maxMin" : "minMax")), val("delete", 0), val("axPos", horizontal ? "l" : "b"), val("numFmt", "").replace('val=""', 'formatCode="General" sourceLinked="0"'), val("majorTickMark", "none"), val("minorTickMark", "none"), val("tickLblPos", "low"), line("#B9B2CC"), text, val("crossAx", 222_222_222), val("crosses", "autoZero"), val("auto", 0), val("lblAlgn", "ctr"), val("lblOffset", 100), val("noMultiLvlLbl", 1)),
    xml("c:valAx", {}, val("axId", 222_222_222), xml("c:scaling", {}, val("orientation", "minMax"), n.max !== null && val("max", n.max), n.min !== null && val("min", n.min)), val("delete", n.axis ? 0 : 1), val("axPos", horizontal ? "b" : "l"), n.axis && xml("c:majorGridlines", {}, line("#E4E0EE")), val("numFmt", "").replace('val=""', 'formatCode="General" sourceLinked="0"'), val("majorTickMark", "none"), val("minorTickMark", "none"), val("tickLblPos", "nextTo"), xml("c:spPr", {}, xml("a:ln", {}, "<a:noFill/>")), text, val("crossAx", 111_111_111), val("crosses", horizontal ? "max" : "autoZero"), val("crossBetween", n.kind === "area" ? "midCat" : "between")),
  ];
  return xml("c:chartSpace", { "xmlns:c": "http://schemas.openxmlformats.org/drawingml/2006/chart", "xmlns:a": A, "xmlns:r": R }, val("roundedCorners", 0),
    xml("c:chart", {}, val("autoTitleDeleted", 1), xml("c:plotArea", {}, "<c:layout/>", plot, ...axis), n.legend !== "none" && xml("c:legend", {}, val("legendPos", { top: "t", right: "r", bottom: "b" }[n.legend]), val("overlay", 0), text), val("plotVisOnly", 1), val("dispBlanksAs", "gap")),
    xml("c:spPr", {}, "<a:noFill/>", xml("a:ln", {}, "<a:noFill/>")), text, xml("c:externalData", { "r:id": "rId1" }, val("autoUpdate", 0)));
}

export function writeWorkbook(n: ChartNode): Uint8Array {
  const S = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const O = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  const rows = chartGrid(n).map((line, r) => xml("row", { r: r + 1 }, ...line.map((text, c) => {
    const ref = `${column(c)}${r + 1}`;
    if (r > 0 && c > 0) {
      const value = n.series[c - 1]?.values[r - 1];
      return typeof value === "number" && xml("c", { r: ref }, `<v>${value}</v>`);
    }
    return text !== "" && xml("c", { r: ref, t: "inlineStr" }, xml("is", {}, `<t xml:space="preserve">${escapeXml(text)}</t>`));
  })));
  return storeZip(new Map([
    ["[Content_Types].xml", xmlFile(xml("Types", { xmlns: TYPES }, xml("Default", { Extension: "rels", ContentType: "application/vnd.openxmlformats-package.relationships+xml" }), xml("Default", { Extension: "xml", ContentType: "application/xml" }), xml("Override", { PartName: "/xl/workbook.xml", ContentType: `${O}.sheet.main+xml` }), xml("Override", { PartName: "/xl/worksheets/sheet1.xml", ContentType: `${O}.worksheet+xml` })))],
    ["_rels/.rels", xmlFile(xml("Relationships", { xmlns: REL }, xml("Relationship", { Id: "rId1", Type: `${R}/officeDocument`, Target: "xl/workbook.xml" })))],
    ["xl/workbook.xml", xmlFile(xml("workbook", { xmlns: S, "xmlns:r": R }, xml("sheets", {}, xml("sheet", { name: "Sheet1", sheetId: 1, "r:id": "rId1" }))))],
    ["xl/_rels/workbook.xml.rels", xmlFile(xml("Relationships", { xmlns: REL }, xml("Relationship", { Id: "rId1", Type: `${R}/worksheet`, Target: "worksheets/sheet1.xml" })))],
    ["xl/worksheets/sheet1.xml", xmlFile(xml("worksheet", { xmlns: S }, xml("sheetData", {}, ...rows)))],
  ]));
}
