"use client";
import { useState } from "react";

/** A read-only value (code snippet, webhook URL…) with a copy button. */
export function CopyField({ value, label, multiline = false }: { value: string; label: string; multiline?: boolean }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); } catch {
      const ta = document.createElement("textarea"); ta.value = value; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove();
    }
    setDone(true); setTimeout(() => setDone(false), 1600);
  };
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[13.5px] font-semibold text-[#3d4757]">{label}</span>
      <div className="flex flex-wrap items-stretch gap-2">
        {multiline
          ? <pre className="m-0 min-w-0 flex-1 overflow-x-auto rounded-xl border border-[#d9d0bd] bg-[#0f2440] p-4 font-mono text-[13px] leading-relaxed whitespace-pre-wrap break-all text-[#e6edf7] select-all">{value}</pre>
          : <code className="flex min-h-11 min-w-0 flex-1 items-center overflow-x-auto rounded-xl border border-[#d9d0bd] bg-[#faf8f3] px-3 font-mono text-[13px] break-all select-all">{value}</code>}
        <button type="button" onClick={copy} className="btn-navy min-h-11 self-start">{done ? "✓" : "Copy"}</button>
      </div>
    </div>
  );
}
