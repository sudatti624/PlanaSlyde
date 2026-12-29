import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { assetBytes } from "@/editor/assets";
import { closeCrop, cropSelected } from "@/editor/pictureActions";
import { pictureOf } from "@/engine/media";
import type { AssetInfo } from "@/engine/model";
import { dragCrop, FULL_CROP, shapeCrop, visibleCrop, type Crop, type CropHandle, type PictureNode } from "@/engine/picture";
import type { MessageKey } from "@/i18n/messages";
import { useDocument, useEditor, useSelectedNodes, useT } from "../hooks";
import { Button } from "../primitives/Button";
import { Segmented } from "../primitives/Fields";
import { Modal } from "../primitives/Modal";

const HANDLES: CropHandle[] = [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((x) => ({ x, y }) as CropHandle)).filter((h) => h.x !== 0 || h.y !== 0);
const CURSOR = (h: CropHandle) => (h.x === 0 ? "ns-resize" : h.y === 0 ? "ew-resize" : h.x === h.y ? "nwse-resize" : "nesw-resize");
const SHAPES = { free: null, original: null, "1:1": 1, "4:3": 4 / 3, "16:9": 16 / 9, "9:16": 9 / 16 } as const;
type ShapeName = keyof typeof SHAPES;
const LABELS: Partial<Record<ShapeName, MessageKey>> = { free: "cropFree", original: "cropOriginal" };
const BOX = { width: 660, height: 420 };

export function CropDialog() {
  const t = useT();
  const open = useEditor((s) => s.cropOpen);
  const [node] = useSelectedNodes();
  const doc = useDocument();
  const picture = node?.type === "image" || node?.type === "video" ? node : null;
  const info = picture && doc?.assets[pictureOf(picture) ?? ""];
  return (
    <Modal open={open && Boolean(info)} onOpenChange={(o) => !o && closeCrop()} title={t("crop")} description={t("cropHint")} wide>
      {picture && info && <CropEditor node={picture} info={info} />}
    </Modal>
  );
}

function CropEditor({ node, info }: { node: PictureNode; info: AssetInfo }) {
  const t = useT();
  const [crop, setCrop] = useState<Crop>(() => visibleCrop(info, node));
  const [shape, setShape] = useState<ShapeName>("free");
  const canvas = useRef<HTMLImageElement>(null);
  const drag = useRef<{ x: number; y: number; crop: Crop; handle: CropHandle } | null>(null);
  const scale = Math.min(BOX.width / info.width, BOX.height / info.height);
  const [width, height] = [info.width * scale, info.height * scale];
  const ratioOf = (name: ShapeName) => (name === "original" ? 1 : SHAPES[name] === null ? null : (SHAPES[name] * info.height) / info.width);

  useEffect(() => {
    const bytes = assetBytes(info.id);
    if (!bytes || !canvas.current) return;
    const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: info.mime }));
    canvas.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [info]);

  const start = (e: PointerEvent, handle: CropHandle) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, crop, handle };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (d) setCrop(dragCrop(d.crop, d.handle, (e.clientX - d.x) / width, (e.clientY - d.y) / height, ratioOf(shape)));
  };
  const end = () => void (drag.current = null);
  const onKeyDown = (e: KeyboardEvent) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!step) return;
    e.preventDefault();
    const [x = 0, y = 0] = step;
    // With Shift, the arrows move the right or the lower side.
    const handle: CropHandle = e.shiftKey ? { x: x === 0 ? 0 : 1, y: y === 0 ? 0 : 1 } : { x: 0, y: 0 };
    setCrop(dragCrop(crop, handle, x * 0.01, y * 0.01, ratioOf(shape)));
  };
  const area = { left: crop.x * width, top: crop.y * height, width: crop.width * width, height: crop.height * height };

  return (
    <div className="grid gap-4">
      <div className="grid h-[436px] place-items-center rounded-[16px] bg-field">
        <div className="relative select-none" style={{ width, height }}>
          <img ref={canvas} alt="" draggable={false} className="size-full" />
          <div className="absolute inset-0 overflow-hidden">
            <div
              role="application" aria-label={t("cropArea")} tabIndex={0} data-crop={[crop.x, crop.y, crop.width, crop.height].map((v) => v.toFixed(3)).join()}
              onKeyDown={onKeyDown} onPointerDown={(e) => start(e, { x: 0, y: 0 })} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
              className="absolute cursor-move touch-none outline-2 outline-white shadow-[0_0_0_9999px_rgb(20_12_40/.55)] focus-visible:outline-selection"
              style={area}
            >
              <span aria-hidden className="absolute inset-x-0 top-1/3 h-1/3 border-y border-white/45" />
              <span aria-hidden className="absolute inset-y-0 left-1/3 w-1/3 border-x border-white/45" />
            </div>
          </div>
          {HANDLES.map((h) => (
            <span
              key={`${h.x},${h.y}`} data-handle={`${h.x},${h.y}`} onPointerDown={(e) => start(e, h)} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
              className="absolute grid size-6 -translate-1/2 touch-none place-items-center"
              style={{ left: area.left + (area.width * (h.x + 1)) / 2, top: area.top + (area.height * (h.y + 1)) / 2, cursor: CURSOR(h) }}
            ><span className="size-3 rounded-full border-2 border-selection bg-white shadow-sm" /></span>
          ))}
        </div>
      </div>
      <Segmented<ShapeName>
        label={t("cropShape")} value={shape}
        onChange={(name) => {
          setShape(name);
          const ratio = ratioOf(name);
          if (ratio !== null) setCrop(shapeCrop(crop, ratio));
        }}
        options={(Object.keys(SHAPES) as ShapeName[]).map((value) => ({ value, label: LABELS[value] ? t(LABELS[value]) : value }))}
      />
      <div className="flex items-center gap-2">
        <Button variant="soft" onClick={() => { setShape("free"); setCrop(FULL_CROP); }}>{t("cropReset")}</Button>
        <span className="flex-1" />
        <Button variant="soft" onClick={closeCrop}>{t("cancel")}</Button>
        <Button variant="primary" onClick={() => cropSelected(crop)}>{t("cropApply")}</Button>
      </div>
    </div>
  );
}
