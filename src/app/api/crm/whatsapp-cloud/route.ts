import { after } from "next/server";
import { createHmac, timingSafeEqual } from "node:crypto";
import { upsertLead } from "@/lib/crm/leads";
import { crmSecret } from "@/lib/crm/setup";
import { onNewLead } from "@/lib/crm/automations";
import { aiAnswersCrm, aiReplyToLead } from "@/lib/agent/crm-bridge";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * Meta WhatsApp Cloud API webhook (the official API, replaces GREEN-API when configured).
 * Setup (developers.facebook.com → your app → WhatsApp → Configuration):
 *   Callback URL: https://YOUR-SITE/api/crm/whatsapp-cloud     Verify token: META_VERIFY_TOKEN (shown in /admin/crm/settings)
 *   Subscribe to the "messages" field.
 * Env: WHATSAPP_CLOUD_PHONE_ID, WHATSAPP_CLOUD_TOKEN, META_APP_SECRET (signature check).
 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const token = crmSecret("META_VERIFY_TOKEN");
  if (token && q.get("hub.mode") === "subscribe" && q.get("hub.verify_token") === token) return new Response(q.get("hub.challenge") ?? "");
  return new Response("Forbidden", { status: 403 });
}

type Msg = {
  from: string; type: string;
  text?: { body?: string };
  button?: { text?: string };
  interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } };
  image?: { caption?: string }; video?: { caption?: string }; document?: { caption?: string; filename?: string };
};
type Body = {
  object?: string;
  entry?: { changes?: { field?: string; value?: { metadata?: { phone_number_id?: string }; contacts?: { wa_id: string; profile?: { name?: string } }[]; messages?: Msg[] } }[] }[];
};

function validSignature(raw: string, header: string | null) {
  const secret = process.env.META_APP_SECRET;
  if (!secret || !header?.startsWith("sha256=")) return false;
  const expected = Buffer.from(`sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`);
  const got = Buffer.from(header);
  return expected.length === got.length && timingSafeEqual(expected, got);
}

const textOf = (m: Msg) =>
  m.text?.body ?? m.button?.text ?? m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title
  ?? m.image?.caption ?? m.video?.caption ?? m.document?.caption ?? `[${m.type}]`;

export async function POST(req: Request) {
  const raw = await req.text();
  if (!validSignature(raw, req.headers.get("x-hub-signature-256"))) return new Response("Unauthorized", { status: 401 });
  const body = JSON.parse(raw) as Body;
  if (body.object !== "whatsapp_business_account") return Response.json({ ok: true });
  const ownId = process.env.WHATSAPP_CLOUD_PHONE_ID;
  const ai = await aiAnswersCrm();

  for (const e of body.entry ?? []) {
    for (const c of e.changes ?? []) {
      const v = c.value;
      if (c.field !== "messages" || !v?.messages?.length) continue; // delivery statuses etc.
      if (ownId && v.metadata?.phone_number_id && v.metadata.phone_number_id !== ownId) continue;
      for (const m of v.messages) {
        const text = textOf(m);
        const name = v.contacts?.find((x) => x.wa_id === m.from)?.profile?.name || null;
        const { lead, created } = await upsertLead({ phone: m.from, name, source: "whatsapp", message: text, channel: "whatsapp" });
        if (created) await onNewLead(lead, { autoReply: !ai });
        if (ai) after(() => aiReplyToLead(lead, "whatsapp", text));
      }
    }
  }
  return Response.json({ ok: true });
}
