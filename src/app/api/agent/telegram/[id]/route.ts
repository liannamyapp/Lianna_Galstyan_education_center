import { after, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { botById, conversationFor, handleIncoming, sendTelegram, tooFast } from "@/lib/agent/core";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Telegram webhook of one client's bot (set automatically when the owner pastes the token). */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const bot = await botById(id);
  const got = req.headers.get("x-telegram-bot-api-secret-token") || "";
  if (!bot?.telegramSecret || !same(got, bot.telegramSecret)) return new NextResponse("forbidden", { status: 403 });
  const u = await req.json().catch(() => null) as { message?: { chat?: { id?: number; type?: string }; from?: { first_name?: string; last_name?: string; username?: string }; text?: string } } | null;
  const m = u?.message;
  if (!m?.chat?.id || m.chat.type !== "private" || !m.text) return NextResponse.json({ ok: true });
  const chatId = String(m.chat.id);
  const name = [m.from?.first_name, m.from?.last_name].filter(Boolean).join(" ") || m.from?.username || null;
  const text = m.text;
  // answer Telegram at once; the AI works after the response is sent
  after(async () => {
    const conv = await conversationFor(bot, "telegram", chatId, name);
    if (!conv) return;
    if (m.text === "/start") { await sendTelegram(bot, chatId, bot.welcome || "Բարև Ձեզ 👋 Ինչո՞վ կարող եմ օգնել։ / Здравствуйте! Чем могу помочь? / Hello! How can I help?"); return; }
    if (await tooFast(conv.id)) return;
    const reply = await handleIncoming(bot, conv, text);
    if (reply) await sendTelegram(bot, chatId, reply);
  });
  return NextResponse.json({ ok: true });
}
