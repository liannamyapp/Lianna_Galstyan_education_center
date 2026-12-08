"use client";
import { useState } from "react";
import { Icon } from "./Icon";

/** Copy / share buttons for the learner's invitation code and link. */
export function ShareInvite({ code, link, text, labels }: { code: string; link: string; text: string; labels: { code: string; link: string; copy: string; copied: string; share: string } }) {
  const [done, setDone] = useState<string | null>(null);
  const copy = async (v: string, k: string) => {
    try { await navigator.clipboard.writeText(v); } catch {
      const ta = document.createElement("textarea"); ta.value = v; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove();
    }
    setDone(k); setTimeout(() => setDone(null), 1800);
  };
  const share = async () => {
    if (navigator.share) { try { await navigator.share({ text, url: link }); return; } catch { return; } }
    copy(text, "text");
  };
  const enc = encodeURIComponent(text);
  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="m-0 mb-1.5 text-[13px] font-semibold text-[#c9d3e1]">{labels.code}</p>
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="rounded-xl border border-dashed border-gold-500/70 bg-white/5 px-4 py-2.5 font-mono text-[clamp(20px,5vw,26px)] font-bold tracking-[0.12em] text-gold-300 select-all">{code}</span>
          <button type="button" onClick={() => copy(code, "code")} className="btn-gold min-h-11">{done === "code" ? `✓ ${labels.copied}` : labels.copy}</button>
        </div>
      </div>
      <div>
        <p className="m-0 mb-1.5 text-[13px] font-semibold text-[#c9d3e1]">{labels.link}</p>
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="min-w-0 flex-[1_1_240px] truncate rounded-xl bg-white/10 px-3.5 py-2.5 text-[14px] text-white select-all">{link}</span>
          <button type="button" onClick={() => copy(link, "link")} className="btn-ghost min-h-11">{done === "link" ? `✓ ${labels.copied}` : labels.copy}</button>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={share} className="btn-ghost min-h-11"><Icon name="send" size={17} />{done === "text" ? `✓ ${labels.copied}` : labels.share}</button>
        <a href={`https://wa.me/?text=${enc}`} target="_blank" rel="noopener noreferrer" className="btn-ghost min-h-11"><Icon name="whatsapp" size={17} />WhatsApp</a>
        <a href={`https://t.me/share/url?url=${encodeURIComponent(link)}&text=${enc}`} target="_blank" rel="noopener noreferrer" className="btn-ghost min-h-11"><Icon name="telegram" size={17} />Telegram</a>
      </div>
    </div>
  );
}
