import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, s } from "@/db";
import { botByKey, conversationFor, handleIncoming, messagesOf, MAX_MSG, tooFast } from "@/lib/agent/core";
import { botWorks } from "@/lib/agent/plans";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const tokenOk = (t: unknown): t is string => typeof t === "string" && /^[A-Za-z0-9_-]{20,64}$/.test(t);
const view = (m: { id: string; role: string; body: string; createdAt: Date }) => ({ id: m.id, role: m.role === "user" ? "user" : "bot", body: m.body, at: m.createdAt.toISOString() });

/** The website widget (iframe on our own domain) sends the visitor's message here and gets the assistant's reply. */
export async function POST(req: Request) {
  const j = await req.json().catch(() => null) as { k?: string; t?: string; message?: string } | null;
  if (!j || !tokenOk(j.t) || typeof j.message !== "string") return NextResponse.json({ error: "bad request" }, { status: 400 });
  const bot = await botByKey(j.k);
  if (!bot) return NextResponse.json({ error: "not found" }, { status: 404 });
  if (!botWorks(bot)) return NextResponse.json({ error: "inactive" }, { status: 403 });
  const text = j.message.trim().slice(0, MAX_MSG);
  if (!text) return NextResponse.json({ error: "empty" }, { status: 400 });
  const conv = await conversationFor(bot, "web", j.t);
  if (!conv) return NextResponse.json({ error: "server" }, { status: 500 });
  if (await tooFast(conv.id)) return NextResponse.json({ error: "slow down" }, { status: 429 });
  const reply = await handleIncoming(bot, conv, text);
  return NextResponse.json({ reply });
}

/** New messages since `after` (the owner's personal replies reach the visitor this way). */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const t = u.searchParams.get("t");
  const bot = await botByKey(u.searchParams.get("k"));
  if (!bot || !tokenOk(t)) return NextResponse.json({ messages: [] });
  const [conv] = await db.select().from(s.agentConversations)
    .where(and(eq(s.agentConversations.botId, bot.id), eq(s.agentConversations.channel, "web"), eq(s.agentConversations.externalId, t))).limit(1);
  if (!conv) return NextResponse.json({ messages: [], human: false });
  const after = u.searchParams.get("after");
  const d = after ? new Date(after) : undefined;
  const msgs = await messagesOf(conv.id, d && !isNaN(d.getTime()) ? d : undefined);
  return NextResponse.json({ messages: msgs.map(view), human: conv.humanMode });
}
