/** Course prices by format. Pure functions, usable on the server and in the browser. */

/** Discount for paying the whole course at once, when no one-time price is set by hand. */
export const FULL_PAYMENT_DISCOUNT = 0.05;

export type Format = "group" | "individual" | "pro";

export type PriceSource = {
  priceMonthly: number; priceFull: number | null;
  priceIndividual: number; priceIndividualFull: number | null;
  months: number;
  proPriceMonthly?: number | null; proPriceFull?: number | null; proMonths?: number | null; proOnly?: boolean | null;
};

export type FormatPrice = { monthly: number; months: number; total: number; full: number };

const round50 = (n: number) => Math.round(n / 50) * 50;

/** One-time price: the one set by hand, otherwise the monthly total minus the full-payment discount. */
export function fullPrice(monthly: number, months: number, explicit?: number | null) {
  if (explicit && explicit > 0) return explicit;
  return round50(monthly * Math.max(1, months) * (1 - FULL_PAYMENT_DISCOUNT));
}

export function hasPro(c: PriceSource) {
  return Boolean(c.proPriceMonthly && c.proPriceMonthly > 0);
}

/** Formats a learner can choose for this course. Pro-only courses offer just the Pro track. */
export function formatsOf(c: PriceSource): Format[] {
  if (c.proOnly && hasPro(c)) return ["pro"];
  return hasPro(c) ? ["group", "individual", "pro"] : ["group", "individual"];
}

export function normalizeFormat(c: PriceSource, raw: string | null | undefined): Format {
  const list = formatsOf(c);
  return list.includes(raw as Format) ? (raw as Format) : list[0];
}

export function monthsFor(c: PriceSource, format: string) {
  return Math.max(1, format === "pro" ? c.proMonths || c.months : c.months);
}

export function priceOf(c: PriceSource, format: string): FormatPrice {
  const months = monthsFor(c, format);
  if (format === "pro" && hasPro(c)) {
    const monthly = c.proPriceMonthly!;
    return { monthly, months, total: monthly * months, full: fullPrice(monthly, months, c.proPriceFull) };
  }
  if (format === "individual") {
    return { monthly: c.priceIndividual, months, total: c.priceIndividual * months, full: fullPrice(c.priceIndividual, months, c.priceIndividualFull) };
  }
  return { monthly: c.priceMonthly, months, total: c.priceMonthly * months, full: fullPrice(c.priceMonthly, months, c.priceFull) };
}

/** The price shown first on cards: the Pro track for Pro-only courses, otherwise the group format. */
export function headlineFormat(c: PriceSource): Format {
  return formatsOf(c)[0];
}
