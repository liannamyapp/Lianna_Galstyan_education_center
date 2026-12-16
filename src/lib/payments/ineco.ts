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
    ok: String(d.errorCode ?? "0") === "0",
    orderStatus: d.orderStatus === undefined || d.orderStatus === null ? null : Number(d.orderStatus),
    orderNumber: d.orderNumber,
    amount: Number(d.amount) / mult(), // back in whole drams
  };
}
