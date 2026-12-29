import { memo, useEffect, useRef, useState } from "react";
import { renderThumbnail } from "@/editor/thumbnails";
import type { PlanaDocument, Slide } from "@/engine/model";

interface ThumbnailProps { slide: Slide; size: PlanaDocument["slideSize"]; assets: PlanaDocument["assets"] }

/** Drawn by the canvas renderer, only while it is scrolled into view. */
export const Thumbnail = memo(function Thumbnail({ slide, size, assets }: ThumbnailProps) {
  const holder = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!holder.current) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry?.isIntersecting ?? false), { rootMargin: "200px" });
    observer.observe(holder.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!visible) return;
    let active = true;
    const timer = setTimeout(() => {
      void renderThumbnail(slide, { slideSize: size, assets }).then((canvas) => {
        if (!active || !canvas) return;
        canvas.className = "block size-full";
        holder.current?.replaceChildren(canvas);
      });
    }, 120);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [slide, size, assets, visible]);
  return <span ref={holder} className="block w-full overflow-hidden rounded-[10px] bg-white outline outline-line" style={{ aspectRatio: size.width / size.height }} />;
});
