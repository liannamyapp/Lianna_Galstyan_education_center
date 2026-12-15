import "server-only";

/** Newer instances have their own host (console → apiUrl), e.g. https://7107.api.greenapi.com */
export const greenApiUrl = () => (process.env.GREEN_API_URL || "https://api.green-api.com").replace(/\/$/, "");
const cfg = () => ({ id: process.env.GREEN_API_ID_INSTANCE, token: process.env.GREEN_API_TOKEN });
const cloud = () => ({ phoneId: process.env.WHATSAPP_CLOUD_PHONE_ID, token: process.env.WHATSAPP_CLOUD_TOKEN });
/** Meta's official WhatsApp Cloud API is configured: it is used instead of GREEN-API. */
export const whatsappCloudEnabled = () => Boolean(cloud().phoneId && cloud().token);
export const whatsappEnabled = () => whatsappCloudEnabled() || Boolean(cfg().id && cfg().token);

const toDigits = (phone: string | null | undefined) => {
  let digits = (phone || "").replace(/\D/g, "");
  if (digits.startsWith("0") && digits.length === 9) digits = "374" + digits.slice(1); // 077123456 → 37477123456
  return digits;
};

/**
 * Meta WhatsApp Cloud API. Free-form text is delivered only within 24 h of the person's last message
 * (customer service window); outside it Meta refuses and we return false.
 */
async function sendCloud(digits: string, text: string) {
  const { phoneId, token } = cloud();
  try {
    const r = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneId!)}/messages`, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ messaging_product: "whatsapp", to: digits, type: "text", text: { body: text.slice(0, 4000), preview_url: true } }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) console.error("[whatsapp cloud]", r.status, (await r.text().catch(() => "")).slice(0, 300));
    return r.ok;
  } catch (e) { console.error("[whatsapp cloud] failed", e); return false; }
}

/** Sends a WhatsApp message (Meta Cloud API if configured, otherwise GREEN-API). Never throws. Returns true on success. */
export async function sendWhatsApp(phone: string | null | undefined, text: string): Promise<boolean> {
  const digits = toDigits(phone);
  if (digits.length < 10) return false;
  if (whatsappCloudEnabled()) return sendCloud(digits, text);
  const { id, token } = cfg();
  if (!id || !token) return false;
  try {
    const r = await fetch(`${greenApiUrl()}/waInstance${id}/sendMessage/${token}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chatId: `${digits}@c.us`, message: text }),
      signal: AbortSignal.timeout(8000),
    });
    return r.ok;
  } catch (e) {
    console.error("[whatsapp] failed", e);
    return false;
  }
}

/** Sends a WhatsApp message to the admin (GREEN_API_ADMIN_PHONE). */
export async function notifyAdminWhatsApp(text: string) {
  await sendWhatsApp(process.env.GREEN_API_ADMIN_PHONE, text);
}

/** Which WhatsApp number is linked to the GREEN-API instance, and whether it is authorized. Never throws. */
export async function greenApiAccount(): Promise<{ phone: string | null; state: string } | null> {
  const { id, token } = cfg();
  if (!id || !token) return null;
  const base = `${greenApiUrl()}/waInstance${id}`;
  try {
    const [st, set] = await Promise.all([
      fetch(`${base}/getStateInstance/${token}`, { signal: AbortSignal.timeout(6000), cache: "no-store" }).then((r) => r.json()) as Promise<{ stateInstance?: string }>,
      fetch(`${base}/getSettings/${token}`, { signal: AbortSignal.timeout(6000), cache: "no-store" }).then((r) => r.json()) as Promise<{ wid?: string }>,
    ]);
    const digits = (set.wid || "").replace(/@.*$/, "").replace(/\D/g, "");
    return { phone: digits || null, state: st.stateInstance || "unknown" };
  } catch {
    return { phone: null, state: "unreachable" };
  }
}
