import { Switch } from "radix-ui";

interface ToggleProps { label: string; hint?: string; strong?: boolean; checked: boolean; onChange: (on: boolean) => void }

export const Toggle = ({ label, hint, strong = false, checked, onChange }: ToggleProps) => (
  <label className="flex items-center justify-between gap-4">
    <span>
      <span className={strong ? "font-medium" : undefined}>{label}</span>
      {hint && <span className="block text-xs text-ink-soft">{hint}</span>}
    </span>
    <Switch.Root checked={checked} onCheckedChange={onChange} className="h-6 w-10 shrink-0 rounded-full bg-active p-0.5 transition-colors data-[state=checked]:bg-selection">
      <Switch.Thumb className="block size-5 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-4" />
    </Switch.Root>
  </label>
);
