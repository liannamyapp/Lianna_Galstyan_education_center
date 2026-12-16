/**
 * Inecobank vPOS (INECOBANK PG, pg.inecoecom.am) — bank cards ArCa, Visa, Mastercard with 3-D Secure.
 * One-phase payment: register.do → customer pays on the bank page → back to our returnUrl → getOrderStatusExtended.do.
 * Credentials live only in environment variables (INECO_USERNAME / INECO_PASSWORD), never in the repository.
 */
const base = () => (process.env.INECO_BASE_URL || "https://pg.inecoecom.am/payment/rest").replace(/\/+$/, "");
export const inecoEnabled = () => !!(process.env.INECO_USERNAME && process.env.INECO_PASSWORD);
/** AMD has 2 minor digits in ISO 4217: 50 000 ֏ is sent as 5 000 000. Can be changed with INECO_AMOUNT_MULTIPLIER if the bank says otherwise. */
const mult = () => Number(process.env.INECO_AMOUNT_MULTIPLIER || 100);

type IRes = { errorCode?: string | number; errorMessage?: string; [k: string]: unknown };

/** The gateway accepts form fields; if it answers that the login is missing, the same call is repeated as JSON (the bank's manual shows JSON). */
async function call(method: string, params: Record<string, string>): Promise<IRes> {
  const all = { userName: process.env.INECO_USERNAME!, password: process.env.INECO_PASSWORD!, ...params };
  const parse = async (r: Response) => { try { return (await r.json()) as IRes; } catch { return { errorCode: "999", errorMessage: `HTTP ${r.status}` }; } };
  let d = await parse(await fetch(`${base()}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(all).toString(),
    signal: AbortSignal.timeout(20000),
  }));
  if (["4", "5", "999"].includes(String(d.errorCode ?? "0"))) {
    const j = await parse(await fetch(`${base()}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(all),
      signal: AbortSignal.timeout(20000),
    }));
    if (String(j.errorCode ?? "0") === "0" || !("errorCode" in d)) d = j;
  }
  return d;
}

/** Our order number at the bank: unique per attempt, so a second try of the same payment is not rejected as "already registered". */
export const inecoOrderNumber = (orderNo: number) => `ALTA${orderNo}-${Date.now().toString(36)}`.slice(0, 24);
export const inecoOrderNoOf = (bankOrderNumber: unknown) => {
  const m = /^ALTA(\d+)-/.exec(String(bankOrderNumber ?? ""));
  return m ? Number(m[1]) : NaN;
};

export async function inecoInit(p: { orderNo: number; amount: number; description: string; returnUrl: string; locale: string; email?: string }) {
  const lang = p.locale === "ru" ? "ru" : p.locale === "en" ? "en" : "hy";
  const d = await call("register.do", {
    orderNumber: inecoOrderNumber(p.orderNo),
    amount: String(Math.round(p.amount * mult())),
    currency: "051",
    returnUrl: p.returnUrl,
    failUrl: p.returnUrl,
    description: p.description.slice(0, 99),
    language: lang,
    ...(p.email ? { email: p.email } : {}),
  });
  const orderId = typeof d.orderId === "string" ? d.orderId : "";
  const formUrl = typeof d.formUrl === "string" ? d.formUrl : "";
  if (String(d.errorCode ?? "0") !== "0" || !orderId || !formUrl) throw new Error(`Ineco register failed: ${d.errorCode} ${d.errorMessage ?? ""}`);
  return { orderId, formUrl };
}

export async function inecoStatus(orderId: string, locale = "hy") {
  const d = await call("getOrderStatusExtended.do", { orderId, language: locale === "ru" ? "ru" : locale === "en" ? "en" : "hy" });
  return {
    raw: d,
    // errorCode 2 = "order declined" — still a valid answer about the order, so it counts as a readable status
    ok: ["0", "2"].includes(String(d.errorCode ?? "0")) && d.orderStatus !== undefined && d.orderStatus !== null,
    orderStatus: d.orderStatus === undefined || d.orderStatus === null ? null : Number(d.orderStatus),
    orderNumber: d.orderNumber,
    amount: Number(d.amount) / mult(), // back in whole drams
  };
}

/** The bank's own reason for a declined card payment (e.g. "Insufficient funds"), read from what we stored from the status check. */
export function inecoDeclineReason(providerData: unknown, locale: string): string | null {
  const d = (providerData ?? {}) as { actionCode?: unknown; actionCodeDescription?: unknown };
  const code = Number(d.actionCode);
  const own: Record<number, Record<string, string>> = {
    116: { hy: "Քարտի հաշվին բավարար գումար չկա։", ru: "Недостаточно средств на карте.", en: "Insufficient funds on the card." },
    101: { hy: "Քարտի ժամկետն անցել է։", ru: "Срок действия карты истёк.", en: "The card has expired." },
    [-2007]: { hy: "Վճարման ժամանակը սպառվեց։", ru: "Время на оплату истекло.", en: "The payment session timed out." },
  };
  const l = locale === "ru" ? "ru" : locale === "en" ? "en" : "hy";
  if (own[code]) return own[code][l];
  const txt = typeof d.actionCodeDescription === "string" ? d.actionCodeDescription.trim() : "";
  return txt || null;
}

/**
 * Asks the bank for the current state of a pending card payment and records it.
 * Used on return from the bank, on the result page and in the account, so a payment never stays "pending"
 * just because the learner closed the bank page without coming back.
 */
export async function syncInecoPayment(p: { id: string; orderNo: number; amount: number; status: string; providerRef: string | null }, locale = "hy") {
  if (!inecoEnabled() || !p.providerRef || p.status !== "PENDING") return;
  const { markFailed, markPaid } = await import("@/lib/payments");
  const st = await inecoStatus(p.providerRef, locale);
  const sameOrder = inecoOrderNoOf(st.orderNumber) === p.orderNo;
  const { db, s } = await import("@/db");
  const { and, eq } = await import("drizzle-orm");
  // keep the bank's last answer on the still-pending payment, so the admin can see why it has not moved
  await db.update(s.payments).set({ providerData: st.raw }).where(and(eq(s.payments.id, p.id), eq(s.payments.status, "PENDING")));
  if (!st.ok || !sameOrder) return;
  if (st.orderStatus === 2 && st.amount === p.amount) await markPaid(p.id, p.providerRef, st.raw);
  else if (st.orderStatus === 3 || st.orderStatus === 6) await markFailed(p.id, st.raw);
  // 0 / 5: the learner is still on the bank page (or 3-D Secure) — nothing to record yet
}
