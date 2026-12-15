import "server-only";
import { emailHtml, sendMail } from "@/lib/mail";

/**
 * WhatsApp works only through Meta's official WhatsApp Cloud API (ALTA's number +374 41 017066).
 * Env: WHATSAPP_CLOUD_PHONE_ID, WHATSAPP_CLOUD_TOKEN (and META_APP_SECRET for the webhook).
 */
const cloud = () => ({ phoneId: process.env.WHATSAPP_CLOUD_PHONE_ID, token: process.env.WHATSAPP_CLOUD_TOKEN });
export const whatsappCloudEnabled = () => Boolean(cloud().phoneId && cloud().token);
export const whatsappEnabled = whatsappCloudEnabled;

const toDigits = (phone: string | null | undefined) => {
  let digits = (phone || "").replace(/\D/g, "");
  if (digits.startsWith("0") && digits.length === 9) digits = "374" + digits.slice(1); // 077123456 → 37477123456
  return digits;
};

/**
 * Sends a WhatsApp message. Free-form text is delivered only within 24 h of the person's last message
 * (Meta's customer service window); outside it Meta refuses and we return false. Never throws.
 */
export async function sendWhatsApp(phone: string | null | undefined, text: string): Promise<boolean> {
  const { phoneId, token } = cloud();
  const digits = toDigits(phone);
  if (!phoneId || !token || digits.length < 10) return false;
  try {
    const r = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneId)}/messages`, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ messaging_product: "whatsapp", to: digits, type: "text", text: { body: text.slice(0, 4000), preview_url: true } }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) console.error("[whatsapp]", r.status, (await r.text().catch(() => "")).slice(0, 300));
    return r.ok;
  } catch (e) {
    console.error("[whatsapp] failed", e);
    return false;
  }
}

/** Tells the team about something new: by WhatsApp when possible, otherwise by e-mail (ADMIN_EMAIL). */
export async function notifyAdminWhatsApp(text: string) {
  const phone = process.env.ADMIN_WHATSAPP_PHONE;
  if (phone && (await sendWhatsApp(phone, text))) return;
  const to = process.env.ADMIN_EMAIL;
  if (to) await sendMail(to, `ALTA CRM · ${text.split("\n")[0].slice(0, 90)}`, emailHtml("ALTA CRM", text.split("\n").filter(Boolean)));
}
