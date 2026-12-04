"use client";
import { createContext, useContext, useEffect, useState } from "react";

export type Cur = "AMD" | "USD" | "EUR" | "RUB";
export type RatesLite = { USD: number; EUR: number; RUB: number };
type Ctx = { cur: Cur; setCur: (c: Cur) => void; rates: RatesLite };

const CURS: Cur[] = ["AMD", "USD", "EUR", "RUB"];
const SYMBOL: Record<Cur, string> = { AMD: "֏", USD: "$", EUR: "€", RUB: "₽" };
const KEY = "alta_currency";
const intl: Record<string, string> = { hy: "hy-AM", ru: "ru-RU", en: "en-GB" };

const CurrencyCtx = createContext<Ctx>({ cur: "AMD", setCur: () => {}, rates: { USD: 0, EUR: 0, RUB: 0 } });

export function CurrencyProvider({ rates, children }: { rates: RatesLite; children: React.ReactNode }) {
  const [cur, setState] = useState<Cur>("AMD");
  useEffect(() => {
    try { const v = localStorage.getItem(KEY) as Cur | null; if (v && CURS.includes(v)) setState(v); } catch { /* storage unavailable */ }
  }, []);
  const setCur = (c: Cur) => { setState(c); try { localStorage.setItem(KEY, c); } catch { /* storage unavailable */ } };
  return <CurrencyCtx.Provider value={{ cur, setCur, rates }}>{children}</CurrencyCtx.Provider>;
}

function amd(n: number, locale: string) {
  return `${new Intl.NumberFormat(intl[locale] ?? "hy-AM").format(n).replace(/ |,/g, " ")} ֏`;
}

/** Formats an AMD amount in the visitor's chosen currency (rounded; approximate for foreign currencies). */
export function useMoney(locale: string) {
  const { cur, rates } = useContext(CurrencyCtx);
  return (n: number) => {
    if (cur === "AMD" || !rates[cur]) return amd(n, locale);
    const v = n / rates[cur];
    const rounded = v >= 1000 ? Math.round(v / 10) * 10 : Math.round(v);
    const s = new Intl.NumberFormat(intl[locale] ?? "en-GB", { maximumFractionDigits: 0 }).format(rounded).replace(/ /g, " ");
    return cur === "RUB" ? `≈ ${s} ₽` : `≈ ${SYMBOL[cur]}${s}`;
  };
}

/** A price in AMD, shown in the chosen currency. */
export function Price({ amd: n, locale }: { amd: number; locale: string }) {
  const money = useMoney(locale);
  return <>{money(n)}</>;
}

export function CurrencySwitch({ label, note, className = "" }: { label: string; note?: string; className?: string }) {
  const { cur, setCur } = useContext(CurrencyCtx);
  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`}>
      <span className="text-[13px] text-muted">{label}</span>
      <div role="group" aria-label={label} className="inline-flex overflow-hidden rounded-full border border-[#d9d0bd] bg-white">
        {CURS.map((c) => (
          <button key={c} type="button" onClick={() => setCur(c)} aria-pressed={cur === c}
            className={`min-h-9 min-w-11 px-3 text-[13.5px] font-semibold ${cur === c ? "bg-navy-800 text-white" : "text-navy-800 hover:bg-sand"}`}>
            {SYMBOL[c]}
          </button>
        ))}
      </div>
      {note && cur !== "AMD" && <p className="m-0 w-full text-[12.5px] text-muted">{note}</p>}
    </div>
  );
}

/** A translated sentence with a {price} placeholder, e.g. "total {price}"; other {vars} are filled in as text. */
export function PriceText({ tpl, amd: n, locale, vars = {} }: { tpl: string; amd: number; locale: string; vars?: Record<string, string | number> }) {
  const money = useMoney(locale);
  const filled = tpl.replace(/\{(\w+)\}/g, (m, k) => (k === "price" ? m : String(vars[k] ?? m)));
  const [a, b = ""] = filled.split("{price}");
  return <>{a}{money(n)}{b}</>;
}
