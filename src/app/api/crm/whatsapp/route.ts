import { after } from "next/server";
import { aiAnswersCrm, aiReplyToLead } from "@/lib/agent/crm-bridge";
import { findLead, logOutbound, upsertLead } from "@/lib/crm/leads";
import { crmSecret } from "@/lib/crm/setup";
import { onNewLead } from "@/lib/crm/automations";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * GREEN-API webhook: incoming WhatsApp messages become leads / timeline entries.
 * Setup (GREEN-API console → instance settings):
 *   Webhook URL:   https://YOUR-SITE/api/crm/whatsapp
 *   Webhook token: shown in /admin/crm/settings (sent as "Authorization: Bearer <token>").
 *   The site sets both automatically when GREEN_API_ID_INSTANCE / GREEN_API_TOKEN are present.
 *   Enable "Receive webhooks on incoming messages" and "...on messages sent from the phone"
 *   (then your replies from the phone also appear in the CRM timeline).
 */
type Hook = {
  typeWebhook?: string;
  senderData?: { chatId?: string; sender?: string; senderName?: string; chatName?: string; senderContactName?: string };
  messageData?: {
    typeMessage?: string;
    textMessageData?: { textMessage?: string };
    extendedTextMessageData?: { text?: string };
    fileMessageData?: { caption?: string; downloadUrl?: string };
  };
};

export async function POST(req: Request) {
  const token = crmSecret("GREEN_API_WEBHOOK_TOKEN");
  if (!token) return new Response("Not configured", { status: 503 });
  if (req.headers.get("authorization") !== `Bearer ${token}`) return new Response("Unauthorized", { status: 401 });

  const b = (await req.json().catch(() => ({}))) as Hook;
  const kind = b.typeWebhook;
  // "outgoingAPIMessageReceived" = sent by the CRM itself (already logged) → ignore
  if (kind !== "incomingMessageReceived" && kind !== "outgoingMessageReceived") return Response.json({ ok: true, skipped: kind });
  const chatId = b.senderData?.chatId ?? "";
  if (!chatId.endsWith("@c.us")) return Response.json({ ok: true, skipped: "group" }); // ignore group chats

  const md = b.messageData ?? {};
  const text = md.textMessageData?.textMessage ?? md.extendedTextMessageData?.text ?? md.fileMessageData?.caption
    ?? (md.typeMessage ? `[${md.typeMessage}]${md.fileMessageData?.downloadUrl ? ` ${md.fileMessageData.downloadUrl}` : ""}` : "");

  if (kind === "outgoingMessageReceived") {
    // you replied from the phone: log it on an existing lead, never create one (could be a personal chat)
    const lead = await logOutbound({ phone: chatId.replace("@c.us", "") }, text, "whatsapp");
    return Response.json({ ok: true, logged: Boolean(lead) });
  }
  // The instance is the owner's personal number: people saved in the phone's contacts (family, friends)
  // never become leads. Existing leads are always updated.
  const phone = chatId.replace("@c.us", "");
  if (b.senderData?.senderContactName && !(await findLead({ phone }))) return Response.json({ ok: true, skipped: "personal contact" });

  const { lead, created } = await upsertLead({
    phone: chatId.replace("@c.us", ""), name: b.senderData?.senderName || b.senderData?.chatName || null,
    source: "whatsapp", message: text, channel: "whatsapp",
  });
  const ai = await aiAnswersCrm();
  if (created) await onNewLead(lead, { autoReply: !ai });
  // ALTA's assistant answers on WhatsApp (people saved in the phone's contacts were skipped above)
  if (ai) after(() => aiReplyToLead(lead, "whatsapp", text));
  return Response.json({ ok: true, lead: lead.id, created });
}
