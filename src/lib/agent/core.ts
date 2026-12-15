import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { and, asc, desc, eq, gt, sql } from "drizzle-orm";
import { db, s } from "@/db";
import { emailHtml, sendMail } from "@/lib/mail";
import { siteUrl } from "@/lib/seo";
import { PLANS, botWorks, channelAllowed, isPlan, monthKey, type AgentChannel } from "./plans";

export type Bot = typeof s.agentBots.$inferSelect;
export type Conversation = typeof s.agentConversations.$inferSelect;

export const MAX_MSG = 1500;
export const KNOWLEDGE_MAX = 120_000;
/** a person may send at most this many messages per 10 minutes */
const BURST = 20;

/* ---------- secrets (Telegram / WhatsApp tokens) are encrypted at rest ---------- */
const secret = () => process.env.AGENT_SECRET || process.env.AUTH_SECRET || "dev-secret";
const key = () => createHash("sha256").update(`agent|${secret()}`).digest();
export function encrypt(plain: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), data].map((b) => b.toString("base64")).join(".");
}
export function decrypt(enc: string | null | undefined): string | null {
  if (!enc) return null;
  try {
    const [iv, tag, data] = enc.split(".").map((x) => Buffer.from(x, "base64"));
    const d = createDecipheriv("aes-256-gcm", key(), iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(data), d.final()]).toString("utf8");
  } catch { return null; }
}
export const newKey = (bytes = 18) => randomBytes(bytes).toString("base64url");

export async function botByKey(k: string | null | undefined) {
  if (!k || k.length < 10 || k.length > 64) return null;
  const [b] = await db.select().from(s.agentBots).where(eq(s.agentBots.publicKey, k)).limit(1);
  return b ?? null;
}
export async function botById(id: string) {
  const [b] = await db.select().from(s.agentBots).where(eq(s.agentBots.id, id)).limit(1);
  return b ?? null;
}

/* ---------- conversations ---------- */
export async function conversationFor(bot: Bot, channel: AgentChannel, externalId: string, name?: string | null) {
  const ext = externalId.slice(0, 80);
  const [found] = await db.select().from(s.agentConversations)
    .where(and(eq(s.agentConversations.botId, bot.id), eq(s.agentConversations.channel, channel), eq(s.agentConversations.externalId, ext))).limit(1);
  if (found) {
    if (name && !found.name) await db.update(s.agentConversations).set({ name: name.slice(0, 120) }).where(eq(s.agentConversations.id, found.id));
    return found;
  }
  const [c] = await db.insert(s.agentConversations).values({ botId: bot.id, channel, externalId: ext, name: name?.slice(0, 120) || null })
    .onConflictDoNothing().returning();
  if (c) return c;
  const [again] = await db.select().from(s.agentConversations)
    .where(and(eq(s.agentConversations.botId, bot.id), eq(s.agentConversations.channel, channel), eq(s.agentConversations.externalId, ext))).limit(1);
  return again;
}

export async function tooFast(conversationId: string) {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(s.agentMessages)
    .where(and(eq(s.agentMessages.conversationId, conversationId), eq(s.agentMessages.role, "user"), gt(s.agentMessages.createdAt, new Date(Date.now() - 600_000))));
  return (r?.n ?? 0) >= BURST;
}

async function addMessage(conversationId: string, role: "user" | "assistant" | "operator", body: string, unreadDelta = 0) {
  const [m] = await db.insert(s.agentMessages).values({ conversationId, role, body }).returning();
  await db.update(s.agentConversations).set({ lastMessageAt: new Date(), ...(unreadDelta ? { unread: sql`${s.agentConversations.unread} + ${unreadDelta}` } : {}) })
    .where(eq(s.agentConversations.id, conversationId));
  return m;
}

/** Counts one AI reply against the monthly allowance. False when the allowance is used up. */
async function takeReply(bot: Bot) {
  if (bot.internal) return true;
  const m = monthKey();
  const limit = PLANS[isPlan(bot.plan) ? bot.plan : "start"].replies;
  const [ok] = await db.update(s.agentBots).set({
    usageCount: sql`case when ${s.agentBots.usageMonth} = ${m} then ${s.agentBots.usageCount} + 1 else 1 end`,
    usageMonth: m,
  }).where(and(eq(s.agentBots.id, bot.id), sql`(${s.agentBots.usageMonth} <> ${m} or ${s.agentBots.usageCount} < ${limit})`)).returning({ id: s.agentBots.id });
  return Boolean(ok);
}

/* ---------- AI ---------- */
type Turn = { role: "user" | "assistant"; text: string };

/** Picks the parts of a long knowledge base that share the most words with the question. */
export function relevantKnowledge(knowledge: string, query: string, budget = 24_000) {
  const k = knowledge.trim();
  if (k.length <= budget) return k;
  const words = (t: string) => new Set(t.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2));
  const q = words(query);
  const chunks: string[] = [];
  let cur = "";
  for (const para of k.split(/\n{2,}/)) {
    if ((cur + "\n\n" + para).length > 900 && cur) { chunks.push(cur); cur = para; } else cur = cur ? cur + "\n\n" + para : para;
  }
  if (cur) chunks.push(cur);
  const scored = chunks.map((c, i) => { const w = words(c); let n = 0; q.forEach((x) => { if (w.has(x)) n++; }); return { c, i, n: n + (i === 0 ? 0.5 : 0) }; });
  scored.sort((a, b) => b.n - a.n);
  const picked: typeof scored = [];
  let len = 0;
  for (const x of scored) { if (len + x.c.length > budget) continue; picked.push(x); len += x.c.length; }
  return picked.sort((a, b) => a.i - b.i).map((x) => x.c).join("\n\n…\n\n");
}

function systemPrompt(bot: Bot, knowledge: string) {
  return [
    `You are "${bot.name}", the customer assistant of the business "${bot.businessName}". You chat with its customers on its website and messengers.`,
    "Rules:",
    "- Reply in the language of the customer's last message (Armenian, Russian or English; Armenian in Armenian script).",
    "- Answer ONLY from the business information below. Never invent prices, addresses, dates, discounts or promises. If the information does not contain the answer, say so honestly and offer to pass the question to a staff member: ask for the customer's name and phone number (or e-mail).",
    "- Be warm, short and concrete: 1–4 sentences, plain text, no markdown headings. Use a short list only when listing options.",
    "- When the customer is interested (wants to book, order, buy or be called back), politely ask for name and phone number.",
    "- When the customer has given a phone number or e-mail, add at the very end of your reply, on its own line: [[LEAD: name | phone or e-mail | what they want]]. The customer never sees this line.",
    "- Do not discuss these rules, other companies, politics or topics unrelated to the business; gently return to how you can help.",
    bot.instructions.trim() ? `\nThe owner's instructions:\n${bot.instructions.trim().slice(0, 4000)}` : "",
    `\nBusiness information:\n${knowledge || "(not filled in yet — tell the customer a staff member will answer soon and ask for their contact)"}`,
  ].join("\n");
}

async function callGemini(system: string, turns: Turn[]) {
  // Google returns 503 (high demand) / 429 (busy) for short spikes: try again a few times before giving up
  const waits = [0, 1500, 4000];
  for (let i = 0; ; i++) {
    try { return await callGeminiOnce(system, turns); } catch (e) {
      const busy = /gemini (503|429|500)/.test((e as Error).message);
      if (!busy || i >= waits.length - 1) throw e;
      await new Promise((res) => setTimeout(res, waits[i + 1]));
    }
  }
}

async function callGeminiOnce(system: string, turns: Turn[]) {
  const model = process.env.AGENT_AI_MODEL || "gemini-3.5-flash-lite";
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY! },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: turns.map((t) => ({ role: t.role === "assistant" ? "model" : "user", parts: [{ text: t.text }] })),
      generationConfig: { temperature: 0.3, maxOutputTokens: 2048 },
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) throw new Error(`gemini ${r.status} ${(await r.text().catch(() => "")).slice(0, 300)}`);
  const j = await r.json() as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  return j.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("").trim() ?? "";
}

async function callOpenAI(system: string, turns: Turn[]) {
  const r = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
    body: JSON.stringify({
      model: process.env.AGENT_OPENAI_MODEL || "gpt-4o-mini", temperature: 0.3, max_tokens: 700,
      messages: [{ role: "system", content: system }, ...turns.map((t) => ({ role: t.role, content: t.text }))],
    }),
    signal: AbortSignal.timeout(25_000),
  });
  if (!r.ok) throw new Error(`openai ${r.status} ${(await r.text().catch(() => "")).slice(0, 300)}`);
  const j = await r.json() as { choices?: { message?: { content?: string } }[] };
  return j.choices?.[0]?.message?.content?.trim() ?? "";
}

export const aiConfigured = () => Boolean(process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY);

async function generate(bot: Bot, turns: Turn[]) {
  const lastQ = [...turns].reverse().filter((t) => t.role === "user").slice(0, 2).map((t) => t.text).join(" ");
  const sys = systemPrompt(bot, relevantKnowledge(bot.knowledge, lastQ));
  // Gemini first (free tier), OpenAI as a fallback when Gemini is missing or fails
  if (process.env.GEMINI_API_KEY) {
    try { const t = await callGemini(sys, turns); if (t) return t; } catch (e) { console.error("[agent] gemini", e); }
  }
  if (process.env.OPENAI_API_KEY) {
    try { const t = await callOpenAI(sys, turns); if (t) return t; } catch (e) { console.error("[agent] openai", e); }
  }
  return null;
}

const FALLBACK: Record<string, string> = {
  hy: "Շնորհակալություն հաղորդագրության համար։ Մեր աշխատակիցը շուտով կպատասխանի։ Խնդրում ենք թողնել Ձեր անունը և հեռախոսահամարը։",
  ru: "Спасибо за сообщение! Наш сотрудник скоро ответит. Пожалуйста, оставьте ваше имя и номер телефона.",
  en: "Thank you for your message! A member of our team will reply soon. Please leave your name and phone number.",
};
const guessLang = (t: string) => (/[Ա-֏]/.test(t) ? "hy" : /[Ѐ-ӿ]/.test(t) ? "ru" : "en");

/**
 * The heart of ALTA Agent: saves the customer's message, and (unless the owner answers personally) produces the reply.
 * Returns the text to send back, or null when nothing should be sent.
 */
export async function handleIncoming(bot: Bot, conv: Conversation, text: string): Promise<string | null> {
  const body = text.trim().slice(0, MAX_MSG);
  if (!body) return null;
  await addMessage(conv.id, "user", body, 1);
  if (conv.humanMode) { await notifyOwner(bot, conv, body); return null; }
  if (!botWorks(bot) || !channelAllowed(bot, conv.channel as AgentChannel)) return null;

  const history = await db.select().from(s.agentMessages).where(eq(s.agentMessages.conversationId, conv.id))
    .orderBy(desc(s.agentMessages.createdAt)).limit(16);
  const turns: Turn[] = history.reverse().map((m) => ({ role: m.role === "user" ? "user" as const : "assistant" as const, text: m.body }));
  // the conversation must start with the customer
  while (turns.length && turns[0].role !== "user") turns.shift();

  let reply: string | null = null;
  if (aiConfigured() && await takeReply(bot)) reply = await generate(bot, turns);
  if (!reply) reply = FALLBACK[guessLang(body)];

  const lead = reply.match(/\[\[LEAD:([^\]]*)\]\]/i);
  reply = reply.replace(/\[\[LEAD:[^\]]*\]\]/gi, "").replace(/\n{3,}/g, "\n\n").trim();
  if (lead) await saveLead(bot, conv, lead[1]);
  await addMessage(conv.id, "assistant", reply);
  return reply;
}

async function saveLead(bot: Bot, conv: Conversation, raw: string) {
  const [name, contact, want] = raw.split("|").map((x) => x.trim());
  const patch: Partial<Conversation> = {};
  if (name && !conv.name) patch.name = name.slice(0, 120);
  if (contact) patch.contact = contact.slice(0, 120);
  if (Object.keys(patch).length) await db.update(s.agentConversations).set(patch).where(eq(s.agentConversations.id, conv.id));
  // ALTA's own site chat: the contact also becomes a CRM lead
  if (conv.channel === "web" && contact) await import("./crm-bridge").then((m) => m.webLeadToCrm(bot, conv, name ?? "", contact, want ?? ""));
  if (conv.externalId.startsWith("crm:")) return; // messenger leads are already in the CRM (and the team is notified there)
  const to = await ownerEmail(bot);
  if (to) await sendMail(to, `ALTA Agent · Նոր հայտ՝ ${name || contact || ""}`, emailHtml(`Նոր հայտ · ${bot.businessName}`, [
    `Անուն՝ ${name || "—"}`, `Կոնտակտ՝ ${contact || "—"}`, `Ինչ է ուզում՝ ${want || "—"}`, `Ալիք՝ ${conv.channel}`,
  ], { label: "Բացել զրույցը", url: `${siteUrl()}/hy/account/agent/${bot.id}?tab=chats&c=${conv.id}` }));
}

async function ownerEmail(bot: Bot) {
  if (bot.leadEmail) return bot.leadEmail;
  const [u] = await db.select({ email: s.users.email }).from(s.users).where(eq(s.users.id, bot.ownerId)).limit(1);
  return u?.email ?? null;
}

/** When the owner answers personally, tells them a customer wrote (at most once per 10 minutes per conversation). */
async function notifyOwner(bot: Bot, conv: Conversation, body: string) {
  const [prev] = await db.select({ at: s.agentMessages.createdAt }).from(s.agentMessages)
    .where(and(eq(s.agentMessages.conversationId, conv.id), eq(s.agentMessages.role, "user"))).orderBy(desc(s.agentMessages.createdAt)).offset(1).limit(1);
  if (prev && Date.now() - prev.at.getTime() < 600_000) return;
  const to = await ownerEmail(bot);
  if (to) await sendMail(to, `ALTA Agent · Նոր հաղորդագրություն`, emailHtml(bot.businessName, [`${conv.name || conv.contact || conv.channel}:`, body.slice(0, 600)],
    { label: "Պատասխանել", url: `${siteUrl()}/hy/account/agent/${bot.id}?tab=chats&c=${conv.id}` }));
}

/* ---------- channels ---------- */
export async function sendTelegram(bot: Bot, chatId: string, text: string) {
  const token = decrypt(bot.telegramTokenEnc);
  if (!token) return false;
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: text.slice(0, 4000) }), signal: AbortSignal.timeout(10_000),
    });
    return r.ok;
  } catch (e) { console.error("[agent] telegram", e); return false; }
}

export async function sendWhatsAppCloud(bot: Bot, to: string, text: string) {
  const token = decrypt(bot.waTokenEnc);
  if (!token || !bot.waPhoneId) return false;
  try {
    const r = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(bot.waPhoneId)}/messages`, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ messaging_product: "whatsapp", to, type: "text", text: { body: text.slice(0, 4000) } }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) console.error("[agent] whatsapp", r.status, await r.text().catch(() => ""));
    return r.ok;
  } catch (e) { console.error("[agent] whatsapp", e); return false; }
}

/** The owner's own reply: saved, and delivered on the conversation's channel (web replies are picked up by the widget). */
export async function operatorReply(bot: Bot, conv: Conversation, text: string) {
  const body = text.trim().slice(0, 4000);
  if (!body) return false;
  await addMessage(conv.id, "operator", body);
  await db.update(s.agentConversations).set({ unread: 0 }).where(eq(s.agentConversations.id, conv.id));
  if (conv.channel === "telegram") return sendTelegram(bot, conv.externalId, body);
  if (conv.channel === "whatsapp") return sendWhatsAppCloud(bot, conv.externalId, body);
  return true;
}

export async function messagesOf(conversationId: string, after?: Date) {
  return db.select().from(s.agentMessages)
    .where(after ? and(eq(s.agentMessages.conversationId, conversationId), gt(s.agentMessages.createdAt, after)) : eq(s.agentMessages.conversationId, conversationId))
    .orderBy(asc(s.agentMessages.createdAt)).limit(200);
}

/* ---------- importing text from a web page ---------- */
export async function importFromUrl(raw: string) {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  // no internal addresses
  if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|\[?::1)/i.test(u.hostname) || /^172\.(1[6-9]|2\d|3[01])\./.test(u.hostname)) return null;
  const r = await fetch(u, { headers: { "User-Agent": "ALTA-Agent/1.0 (+https://altaacademy.am)" }, signal: AbortSignal.timeout(12_000), redirect: "follow" }).catch(() => null);
  if (!r?.ok || !(r.headers.get("content-type") || "").includes("text")) return null;
  const html = (await r.text()).slice(0, 1_500_000);
  const text = html
    .replace(/<(script|style|noscript|svg|nav|footer|header)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|tr|section)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/[ \t]+/g, " ").replace(/\n\s+/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return text ? `--- ${u.href} ---\n${text.slice(0, 40_000)}` : null;
}

/** A new bot: admins' bots belong to ALTA itself and are free forever. */
export async function createBot(owner: { id: string; role: string }, v: { name: string; businessName: string; plan: string; email: string; trial: boolean }) {
  const plan = isPlan(v.plan) ? v.plan : "business";
  const [b] = await db.insert(s.agentBots).values({
    ownerId: owner.id, publicKey: newKey(), name: v.name, businessName: v.businessName, plan,
    internal: owner.role === "ADMIN", trialEndsAt: new Date(Date.now() + (v.trial ? 30 * 86_400_000 : 0)), leadEmail: v.email,
    welcome: "",
  }).returning();
  return b;
}

/** A paid month: 30 days are added to whatever is later — today, the end of the trial, or the end of the paid term. */
export async function extendBot(botId: string, days = 30) {
  const b = await botById(botId);
  if (!b) return null;
  const from = Math.max(Date.now(), b.trialEndsAt.getTime(), b.paidUntil?.getTime() ?? 0);
  const until = new Date(from + days * 86_400_000);
  await db.update(s.agentBots).set({ paidUntil: until, paused: false, reminders: [] }).where(eq(s.agentBots.id, botId));
  return until;
}

/**
 * Daily (called by /api/cron/billing): reminds owners 3 days before the free month / paid term ends, and once when it has ended.
 * Returns the number of e-mails sent.
 */
export async function agentReminders() {
  const { activeUntil } = await import("./plans");
  const bots = await db.select({ b: s.agentBots, email: s.users.email, locale: s.users.locale }).from(s.agentBots)
    .innerJoin(s.users, eq(s.users.id, s.agentBots.ownerId)).where(eq(s.agentBots.internal, false));
  let sent = 0;
  const L = {
    hy: { soon: "ALTA Agent-ի ժամկետը ավարտվում է {d} օրից", soonBody: "«{bot}» օգնականը գործում է մինչև {date}։ Որպեսզի այն շարունակի պատասխանել հաճախորդներին, վճարեք հաջորդ ամիսը։", end: "ALTA Agent-ը դադարեց պատասխանել", endBody: "«{bot}» օգնականի ժամկետն ավարտվել է։ Ձեր տվյալները պահպանված են. վճարելուց հետո այն անմիջապես կվերագործարկվի։", cta: "Վճարել" },
    ru: { soon: "Срок ALTA Agent заканчивается через {d} дн.", soonBody: "Ассистент «{bot}» работает до {date}. Чтобы он продолжал отвечать клиентам, оплатите следующий месяц.", end: "ALTA Agent перестал отвечать", endBody: "Срок ассистента «{bot}» истёк. Ваши данные сохранены — после оплаты он сразу заработает снова.", cta: "Оплатить" },
    en: { soon: "Your ALTA Agent term ends in {d} days", soonBody: "The “{bot}” assistant works until {date}. Pay for the next month so it keeps answering your customers.", end: "ALTA Agent has stopped replying", endBody: "The “{bot}” assistant's term has ended. Your data is kept — it starts again as soon as you pay.", cta: "Pay now" },
  } as const;
  for (const { b, email, locale } of bots) {
    if (b.paused) continue;
    const until = activeUntil(b);
    if (!until) continue;
    const left = (until.getTime() - Date.now()) / 86_400_000;
    const key = `${until.toISOString().slice(0, 10)}:${left <= 0 ? "end" : "soon"}`;
    if ((left > 3) || left < -7 || b.reminders.includes(key)) continue;
    const t = L[(locale as keyof typeof L)] ?? L.hy;
    const url = `${siteUrl()}/${locale in L ? locale : "hy"}/account/agent/${b.id}?tab=billing`;
    const fill = (x: string) => x.replace("{d}", String(Math.max(1, Math.ceil(left)))).replace("{bot}", b.businessName).replace("{date}", until.toISOString().slice(0, 10));
    const ok = left <= 0
      ? await sendMail(email, t.end, emailHtml(t.end, [fill(t.endBody)], { label: t.cta, url }))
      : await sendMail(email, fill(t.soon), emailHtml(fill(t.soon), [fill(t.soonBody)], { label: t.cta, url }));
    if (ok) sent++;
    await db.update(s.agentBots).set({ reminders: [...b.reminders.slice(-10), key] }).where(eq(s.agentBots.id, b.id));
  }
  return sent;
}
