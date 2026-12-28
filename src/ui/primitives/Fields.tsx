import { Slider } from "radix-ui";
import { useId, useState, type ReactNode } from "react";
import { sealHistory } from "@/editor/documentStore";
import { clamp } from "@/engine/geometry";
import { cn } from "./cn";

const inputStyle = "h-8 w-full min-w-0 rounded-[9px] bg-field px-2.5 tabular-nums outline-none transition-colors select-text hover:bg-hover focus:ring-2 focus:ring-selection";

export const Row = ({ label, htmlFor, children }: { label: string; htmlFor?: string; children: ReactNode }) => (
  <div className="grid grid-cols-[80px_minmax(0,1fr)] items-center gap-2">
    <label htmlFor={htmlFor} className="truncate text-ink-soft" title={label}>{label}</label>
    <div className="flex min-w-0 items-center gap-2">{children}</div>
  </div>
);

interface NumberInputProps {
  id?: string;
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  className?: string;
}

const format = (value: number) => String(Math.round(value * 100) / 100);

/** Applies on Enter, on leaving the field and with the arrow keys. */
export function NumberInput({ id, label, value, onChange, min = -100_000, max = 100_000, step = 1, suffix, className }: NumberInputProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const apply = (text: string) => {
    // Accepts full-width digits, which Japanese input methods produce.
    const parsed = Number.parseFloat(text.normalize("NFKC"));
    if (Number.isFinite(parsed) && format(parsed) !== format(value)) onChange(clamp(parsed, min, max));
    setDraft(null);
  };
  return (
    <div className={cn("relative min-w-0 flex-1", className)}>
      <input
        id={id}
        aria-label={label}
        inputMode="decimal"
        className={cn(inputStyle, suffix && "pr-6 pl-2")}
        value={draft ?? format(value)}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={(e) => {
          if (draft !== null) apply(e.target.value);
          sealHistory();
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter") apply(e.currentTarget.value);
          if (e.key === "Escape") setDraft(null);
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            onChange(clamp(value + (e.key === "ArrowUp" ? 1 : -1) * step * (e.shiftKey ? 10 : 1), min, max));
            setDraft(null);
          }
        }}
      />
      {suffix && <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-xs text-ink-soft">{suffix}</span>}
    </div>
  );
}

export function SliderRow({ label, value, onChange, min = 0, max = 100, step = 1, suffix }: Omit<NumberInputProps, "id" | "className"> & { min?: number; max?: number }) {
  const id = useId();
  return (
    <Row label={label} htmlFor={id}>
      <Slider.Root
        className="relative flex h-8 min-w-0 cursor-pointer flex-1 touch-none items-center"
        value={[clamp(value, min, max)]}
        min={min}
        max={max}
        step={step}
        onValueChange={([v]) => v !== undefined && onChange(v)}
        onValueCommit={sealHistory}
      >
        <Slider.Track className="relative h-1.5 grow rounded-full bg-active">
          <Slider.Range className="absolute h-full rounded-full bg-selection" />
        </Slider.Track>
        <Slider.Thumb aria-label={label} className="relative block size-[18px] rounded-full border-2 before:absolute before:-inset-2 before:content-[''] border-selection bg-white shadow-sm transition-transform hover:scale-115" />
      </Slider.Root>
      <NumberInput id={id} label={label} value={value} onChange={onChange} min={min} step={step} {...(suffix && { suffix })} className="max-w-[68px]" />
    </Row>
  );
}

export function ColorRow({ label, value, onChange }: { label: string; value: string; onChange: (color: string) => void }) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Row label={label} htmlFor={id}>
      <span className="relative size-8 shrink-0 overflow-hidden rounded-[9px] border border-line" style={{ backgroundColor: value }}>
        <input
          type="color"
          aria-label={label}
          className="absolute inset-0 size-full cursor-pointer opacity-0"
          value={value.toLowerCase()}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          onBlur={sealHistory}
        />
      </span>
      <input
        id={id}
        className={cn(inputStyle, "uppercase")}
        value={draft ?? value}
        maxLength={7}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          setDraft(e.target.value);
          const hex = e.target.value.startsWith("#") ? e.target.value : `#${e.target.value}`;
          if (/^#[0-9a-f]{6}$/i.test(hex)) onChange(hex.toUpperCase());
        }}
        onBlur={() => {
          setDraft(null);
          sealHistory();
        }}
      />
    </Row>
  );
}

interface SegmentedProps<T extends string> { label: string; value: T; options: readonly { value: T; label: ReactNode; title?: string }[]; onChange: (value: T) => void }

export const Segmented = <T extends string>({ label, value, options, onChange }: SegmentedProps<T>) => (
  <div role="group" aria-label={label} className="flex min-w-0 flex-1 flex-wrap gap-0.5 rounded-[11px] bg-field p-0.5">
    {options.map((o) => (
      <button
        key={o.value}
        type="button"
        title={o.title}
        aria-label={o.title}
        aria-pressed={o.value === value}
        onClick={() => o.value !== value && onChange(o.value)}
        className="flex h-8 min-w-fit flex-auto items-center justify-center rounded-[9px] px-1.5 whitespace-nowrap text-ink-soft transition-colors hover:text-ink aria-pressed:bg-canvas aria-pressed:font-medium aria-pressed:text-ink aria-pressed:shadow-sm [&_svg]:size-4 [&_svg]:stroke-[1.75]"
      >
        {o.label}
      </button>
    ))}
  </div>
);
