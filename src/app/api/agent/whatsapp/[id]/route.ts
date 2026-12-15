import { after, NextResponse } from "next/server";
import { botById, conversationFor, handleIncoming, sendWhatsAppCloud, tooFast } from "@/lib/agent/core";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Meta checks the webhook once when the owner saves it in the Meta app (hub.challenge). */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const q = new URL(req.url).searchParams;
  const bot = await botById(id);
  if (bot?.waVerifyToken && q.get("hub.mode") === "subscribe" && q.get("hub.verify_token") === bot.waVerifyToken) {
    return new NextResponse(q.get("hub.challenge") ?? "", { status: 200 });
  }
  return new NextResponse("forbidden", { status: 403 });
}

type WaBody = { entry?: { changes?: { value?: {
  metadata?: { phone_number_id?: string };
  contacts?: { wa_id?: string; profile?: { name?: string } }[];
  messages?: { from?: string; type?: string; text?: { body?: string } }[];
} }[] }[] };

/** Incoming WhatsApp messages of one client's number (official WhatsApp Cloud API). */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const bot = await botById(id);
  if (!bot?.waPhoneId) return NextResponse.json({ ok: true });
  const body = await req.json().catch(() => null) as WaBody | null;
  const jobs: { from: string; text: string; name: string | null }[] = [];
  for (const e of body?.entry ?? []) for (const c of e.changes ?? []) {
    const v = c.value;
    if (v?.metadata?.phone_number_id !== bot.waPhoneId) continue; // only this owner's number
    for (const m of v.messages ?? []) {
      if (m.type !== "text" || !m.from || !m.text?.body) continue;
      jobs.push({ from: m.from, text: m.text.body, name: v.contacts?.find((x) => x.wa_id === m.from)?.profile?.name ?? null });
    }
  }
  if (jobs.length) after(async () => {
    for (const j of jobs) {
      const conv = await conversationFor(bot, "whatsapp", j.from, j.name);
      if (!conv || await tooFast(conv.id)) continue;
      const reply = await handleIncoming(bot, conv, j.text);
      if (reply) await sendWhatsAppCloud(bot, j.from, reply);
    }
  });
  return NextResponse.json({ ok: true });
}
