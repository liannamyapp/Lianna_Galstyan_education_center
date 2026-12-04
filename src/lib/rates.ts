import "server-only";
import { unstable_cache } from "next/cache";

/** AMD per 1 unit of currency (USD, EUR, RUB). Used only to show approximate prices; payments are always in AMD. */
export type Rates = { USD: number; EUR: number; RUB: number; date: string; source: string };

// Last known Central Bank of Armenia rates — used only if both live sources are unreachable.
const FALLBACK: Rates = { USD: 363.58, EUR: 422.88, RUB: 4.2331, date: "2026-09-09", source: "fallback" };

const ok = (r: Partial<Rates>) => [r.USD, r.EUR, r.RUB].every((x) => typeof x === "number" && x > 0 && Number.isFinite(x));

/** Central Bank of Armenia official rates (SOAP web service). */
async function fromCba(): Promise<Rates | null> {
  const body = `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><ExchangeRatesLatest xmlns="http://www.cba.am/" /></soap:Body></soap:Envelope>`;
  const res = await fetch("https://api.cba.am/exchangerates.asmx", {
    method: "POST", body, cache: "no-store", signal: AbortSignal.timeout(6000),
    headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: "http://www.cba.am/ExchangeRatesLatest" },
  });
  if (!res.ok) return null;
  const xml = await res.text();
  const pick = (iso: string) => {
    const m = xml.match(new RegExp(`<ISO>${iso}</ISO>[\\s\\S]*?<Amount>([\\d.]+)</Amount>[\\s\\S]*?<Rate>([\\d.]+)</Rate>`));
    return m ? Number(m[2]) / Number(m[1] || 1) : NaN;
  };
  const date = xml.match(/<CurrentDate>([\d-]+)/)?.[1] ?? new Date().toISOString().slice(0, 10);
  const r = { USD: pick("USD"), EUR: pick("EUR"), RUB: pick("RUB"), date, source: "cba.am" };
  return ok(r) ? r : null;
}

/** Backup: open exchange-rate API (AMD base). */
async function fromOpenApi(): Promise<Rates | null> {
  const res = await fetch("https://open.er-api.com/v6/latest/AMD", { cache: "no-store", signal: AbortSignal.timeout(6000) });
  if (!res.ok) return null;
  const j = (await res.json()) as { rates?: Record<string, number>; time_last_update_utc?: string };
  const inv = (k: string) => (j.rates?.[k] ? 1 / j.rates[k] : NaN);
  const r = { USD: inv("USD"), EUR: inv("EUR"), RUB: inv("RUB"), date: new Date(j.time_last_update_utc ?? Date.now()).toISOString().slice(0, 10), source: "open.er-api.com" };
  return ok(r) ? r : null;
}

const load = unstable_cache(async (): Promise<Rates> => {
  for (const f of [fromCba, fromOpenApi]) {
    try { const r = await f(); if (r) return r; } catch (e) { console.error("[rates]", (e as Error).message); }
  }
  return FALLBACK;
}, ["exchange-rates"], { revalidate: 6 * 3600 });

export async function getRates(): Promise<Rates> {
  try { return await load(); } catch { return FALLBACK; }
}
