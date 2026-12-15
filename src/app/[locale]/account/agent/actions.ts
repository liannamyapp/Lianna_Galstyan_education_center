"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { db, s } from "@/db";
import { getCurrentUser } from "@/lib/auth";
import { fmt } from "@/lib/i18n";
import type { ActionResult } from "@/components/ActionForm";
import { agentTexts } from "@/lib/agent/texts";
import { PLANS, isPlan } from "@/lib/agent/plans";
import { botById, createBot, encrypt, importFromUrl, KNOWLEDGE_MAX, newKey, operatorReply } from "@/lib/agent/core";
import { siteUrl } from "@/lib/seo";
import { canPayOnline } from "@/lib/payments";

const str = (fd: FormData, k: string, max = 200) => String(fd.get(k) ?? "").trim().slice(0, max);
const loc = (fd: FormData) => { const l = String(fd.get("locale") || "hy"); return ["hy", "ru", "en"].includes(l) ? l : "hy"; };

/** The bot, only if it belongs to the signed-in user (admins may open any). */
async function ownBot(fd: FormData) {
  const u = await getCurrentUser();
  if (!u) redirect(`/${loc(fd)}/login`);
  const b = await botById(str(fd, "botId", 80));
  if (!b || (b.ownerId !== u.id && u.role !== "ADMIN")) return { u, b: null };
  return { u, b };
}
const back = (fd: FormData, id: string) => revalidatePath(`/${loc(fd)}/account/agent/${id}`);

export async function createBotAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const locale = loc(fd);
  const t = agentTexts(locale).dash;
  const u = await getCurrentUser();
  if (!u) redirect(`/${locale}/login?next=/${locale}/account/agent`);
  const name = str(fd, "name", 60), businessName = str(fd, "businessName", 120), plan = str(fd, "plan", 20);
  if (name.length < 2 || businessName.length < 2 || !isPlan(plan)) return { error: "—" };
  // a Pro subscription allows several assistants, other plans one
  const mine = await db.select({ plan: s.agentBots.plan }).from(s.agentBots).where(eq(s.agentBots.ownerId, u.id));
  const maxBots = u.role === "ADMIN" ? 50 : Math.max(1, ...mine.map((m) => PLANS[isPlan(m.plan) ? m.plan : "start"].bots));
  if (mine.length >= maxBots) return { error: fmt(t.limitBots, { n: maxBots }) };
  // the free month is given once per account (deleting and re-creating an assistant does not renew it)
  const trial = u.role === "ADMIN" || !u.agentTrialAt;
  const b = await createBot(u, { name, businessName, plan, email: u.email, trial });
  if (!u.agentTrialAt) await db.update(s.users).set({ agentTrialAt: new Date() }).where(eq(s.users.id, u.id));
  redirect(`/${locale}/account/agent/${b.id}?tab=setup`);
}

export async function saveSetupAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const { b } = await ownBot(fd);
  if (!b) return { error: "—" };
  const t = agentTexts(loc(fd)).dash;
  const color = str(fd, "color", 7);
  const email = str(fd, "leadEmail", 160);
  await db.update(s.agentBots).set({
    name: str(fd, "name", 60) || b.name,
    businessName: str(fd, "businessName", 120) || b.businessName,
    instructions: str(fd, "instructions", 4000),
    knowledge: str(fd, "knowledge", KNOWLEDGE_MAX),
    welcome: str(fd, "welcome", 400),
    color: /^#[0-9a-f]{6}$/i.test(color) ? color : b.color,
    leadEmail: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null,
    domains: str(fd, "domains", 1000),
  }).where(eq(s.agentBots.id, b.id));
  back(fd, b.id);
  return { ok: true, message: t.saved };
}

export async function importUrlAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const { b } = await ownBot(fd);
  if (!b) return { error: "—" };
  const t = agentTexts(loc(fd)).dash;
  const text = await importFromUrl(str(fd, "url", 500));
  if (!text) return { error: "URL ✗" };
  const knowledge = `${b.knowledge.trim()}\n\n${text}`.trim().slice(0, KNOWLEDGE_MAX);
  await db.update(s.agentBots).set({ knowledge }).where(eq(s.agentBots.id, b.id));
  back(fd, b.id);
  return { ok: true, message: fmt(t.imported, { n: text.length }) };
}

export async function connectTelegramAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const { b } = await ownBot(fd);
  if (!b) return { error: "—" };
  const token = str(fd, "token", 100);
  if (!/^\d{5,15}:[A-Za-z0-9_-]{30,60}$/.test(token)) return { error: "Token ✗" };
  const me = await fetch(`https://api.telegram.org/bot${token}/getMe`, { signal: AbortSignal.timeout(10_000) }).then((r) => r.json()).catch(() => null) as { ok?: boolean; result?: { username?: string } } | null;
  if (!me?.ok) return { error: "Telegram: token ✗" };
  const secret = newKey(24);
  const set = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: `${siteUrl()}/api/agent/telegram/${b.id}`, secret_token: secret, allowed_updates: ["message"], drop_pending_updates: true }),
    signal: AbortSignal.timeout(10_000),
  }).then((r) => r.json()).catch(() => null) as { ok?: boolean; description?: string } | null;
  if (!set?.ok) return { error: `Telegram: ${set?.description ?? "webhook ✗"}` };
  await db.update(s.agentBots).set({ telegramTokenEnc: encrypt(token), telegramSecret: secret, telegramUsername: me.result?.username ?? null }).where(eq(s.agentBots.id, b.id));
  back(fd, b.id);
  return { ok: true, message: `✓ @${me.result?.username ?? ""}` };
}

export async function disconnectTelegramAction(fd: FormData) {
  const { b } = await ownBot(fd);
  if (!b) return;
  const { decrypt } = await import("@/lib/agent/core");
  const token = decrypt(b.telegramTokenEnc);
  if (token) await fetch(`https://api.telegram.org/bot${token}/deleteWebhook`, { signal: AbortSignal.timeout(8000) }).catch(() => null);
  await db.update(s.agentBots).set({ telegramTokenEnc: null, telegramSecret: null, telegramUsername: null }).where(eq(s.agentBots.id, b.id));
  back(fd, b.id);
}

export async function saveWhatsAppAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const { b } = await ownBot(fd);
  if (!b) return { error: "—" };
  const phoneId = str(fd, "phoneId", 40), token = str(fd, "token", 600);
  if (!/^\d{6,25}$/.test(phoneId) || token.length < 30) return { error: "Phone number ID / token ✗" };
  const check = await fetch(`https://graph.facebook.com/v21.0/${phoneId}?fields=display_phone_number`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) })
    .then((r) => r.json()).catch(() => null) as { display_phone_number?: string; error?: { message?: string } } | null;
  if (!check?.display_phone_number) return { error: `Meta: ${check?.error?.message ?? "✗"}` };
  await db.update(s.agentBots).set({ waPhoneId: phoneId, waTokenEnc: encrypt(token), waVerifyToken: b.waVerifyToken || newKey(16) }).where(eq(s.agentBots.id, b.id));
  back(fd, b.id);
  return { ok: true, message: `✓ ${check.display_phone_number}` };
}

export async function disconnectWhatsAppAction(fd: FormData) {
  const { b } = await ownBot(fd);
  if (!b) return;
  await db.update(s.agentBots).set({ waPhoneId: null, waTokenEnc: null }).where(eq(s.agentBots.id, b.id));
  back(fd, b.id);
}

export async function humanModeAction(fd: FormData) {
  const { b } = await ownBot(fd);
  if (!b) return;
  const id = str(fd, "conversationId", 80);
  await db.update(s.agentConversations).set({ humanMode: fd.get("on") === "1", unread: 0 })
    .where(and(eq(s.agentConversations.id, id), eq(s.agentConversations.botId, b.id)));
  back(fd, b.id);
}

export async function operatorReplyAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const { b } = await ownBot(fd);
  if (!b) return { error: "—" };
  const [c] = await db.select().from(s.agentConversations)
    .where(and(eq(s.agentConversations.id, str(fd, "conversationId", 80)), eq(s.agentConversations.botId, b.id))).limit(1);
  if (!c) return { error: "—" };
  const ok = await operatorReply(b, c, str(fd, "body", 4000));
  back(fd, b.id);
  return ok ? { ok: true } : { error: "✗" };
}

export async function changePlanAction(fd: FormData) {
  const { b } = await ownBot(fd);
  const plan = str(fd, "plan", 20);
  if (!b || !isPlan(plan)) return;
  await db.update(s.agentBots).set({ plan }).where(eq(s.agentBots.id, b.id));
  back(fd, b.id);
}

/** One month of the subscription: a pending payment, then the usual checkout page (card / Idram). */
export async function payAction(fd: FormData) {
  const locale = loc(fd);
  const { u, b } = await ownBot(fd);
  if (!b || b.internal) redirect(`/${locale}/account/agent`);
  const method = fd.get("method") === "idram" ? "IDRAM" : "CARD";
  if (!(await canPayOnline(method === "IDRAM" ? "idram" : "card", u.role))) redirect(`/${locale}/account/agent/${b.id}?tab=billing&nopay=1`);
  const plan = isPlan(b.plan) ? b.plan : "business";
  const t = agentTexts(locale).dash;
  const [p] = await db.insert(s.payments).values({
    userId: u.id, agentBotId: b.id, amount: PLANS[plan].price, method, status: "PENDING",
    description: fmt(t.payDesc, { plan: plan[0].toUpperCase() + plan.slice(1), bot: b.businessName }).slice(0, 200),
  }).returning({ id: s.payments.id });
  redirect(`/${locale}/pay/${p.id}`);
}

export async function deleteBotAction(fd: FormData) {
  const locale = loc(fd);
  const { b } = await ownBot(fd);
  if (b) {
    const { decrypt } = await import("@/lib/agent/core");
    const token = decrypt(b.telegramTokenEnc);
    if (token) await fetch(`https://api.telegram.org/bot${token}/deleteWebhook`, { signal: AbortSignal.timeout(8000) }).catch(() => null);
    await db.delete(s.agentBots).where(eq(s.agentBots.id, b.id));
  }
  redirect(`/${locale}/account/agent`);
}
