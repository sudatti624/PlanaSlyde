import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { notify } from "@/editor/editorStore";
import { useT } from "../hooks";
import { Button } from "./Button";

const fail = (e: unknown) => {
  console.warn(e);
  notify("copy", "err.unknown");
};

export function CopyField({ value }: { value: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  return (
    <div className="relative">
      <pre className="overflow-x-auto rounded-2xl bg-field p-4 pr-32 text-xs leading-relaxed whitespace-pre-wrap break-all select-text">{value}</pre>
      <Button variant="soft" className="absolute top-2 right-2 bg-popover" onClick={() => void navigator.clipboard.writeText(value).then(() => setCopied(true), fail)}>
        {copied ? <Check aria-hidden /> : <Copy aria-hidden />}{t(copied ? "copied" : "copy")}
      </Button>
    </div>
  );
}
