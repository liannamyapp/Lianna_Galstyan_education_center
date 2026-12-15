import "server-only";
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { db, s } from "@/db";
import { aiConfigured, botByKey, conversationFor, handleIncoming, type Bot, type Conversation } from "./core";
import type { AgentChannel } from "./plans";
import { normEmail, normPhone, type Lead } from "@/lib/crm/leads";
import { captureLead } from "@/lib/crm/automations";
import { sendToLead } from "@/lib/crm/channels";
import type { Channel } from "@/lib/crm/constants";

/**
 * ALTA's own assistant (Vercel → SITE_AGENT_KEY) is the front line of the CRM:
 *  - it answers people who write to ALTA on WhatsApp, Telegram, Instagram and Messenger (the CRM channels),
 *    and every message, both ways, lands in the lead's CRM timeline;
 *  - contacts it collects in the site chat become CRM leads ("Կայք՝ առցանց չատ").
 * When the team answers a lead personally (from the CRM or from the phone), the assistant stays silent
 * for that lead for HUMAN_PAUSE_H hours, so people never get two answers.
 */
const HUMAN_PAUSE_H = 12;

let cached: { at: number; bot: Bot | null } | null = null;
export async function altaBot(): Promise<Bot | null> {
  const key = process.env.SITE_AGENT_KEY;
  if (!key) return null;
  if (cached && Date.now() - cached.at < 60_000) return cached.bot;
  const bot = await botByKey(key).catch(() => null);
  cached = { at: Date.now(), bot: bot ?? null };
  return cached.bot;
}

/** True when the assistant will answer CRM messages (then the CRM's own "welcome" template is not sent). */
export async function aiAnswersCrm() {
  return aiConfigured() && Boolean(await altaBot());
}

/** Someone from the team wrote to this lead recently (CRM reply or reply from the phone). */
async function humanActive(leadId: string) {
  const since = new Date(Date.now() - HUMAN_PAUSE_H * 3_600_000);
  const [row] = await db.select({ id: s.leadActivities.id }).from(s.leadActivities)
    .where(and(
      eq(s.leadActivities.leadId, leadId), eq(s.leadActivities.type, "message_out"), gt(s.leadActivities.createdAt, since),
      isNull(sql`${s.leadActivities.meta}->>'key'`),
    )).orderBy(desc(s.leadActivities.createdAt)).limit(1);
  return Boolean(row);
}

/**
 * A lead wrote to us on a CRM channel: the assistant answers on the same channel.
 * Never throws (a webhook must always succeed).
 */
export async function aiReplyToLead(lead: Lead, channel: Channel, text: string) {
  try {
    if (channel === "email") return;
    const bot = await altaBot();
    if (!bot || !aiConfigured() || lead.unsubscribed) return;
    if (await humanActive(lead.id)) return;
    let q = text.trim();
    if (!q || /^\[[^\]]*\]$/.test(q)) return; // a file or sticker only: leave it to the team
    if (q.startsWith("/start")) q = lead.locale === "ru" ? "Здравствуйте!" : lead.locale === "en" ? "Hello!" : "Բարև Ձեզ";
    const conv = await conversationFor(bot, channel as AgentChannel, `crm:${lead.id}`, lead.name);
    if (!conv) return;
    const reply = await handleIncoming(bot, conv, q);
    if (!reply) return;
    await sendToLead(lead, channel, { text: reply, key: "ai" });
    await copyContact(conv.id, lead);
  } catch (e) { console.error("[agent→crm] reply", e); }
}

/** The assistant collected a phone number or e-mail in a messenger chat: keep it on the lead too. */
async function copyContact(convId: string, lead: Lead) {
  const [c] = await db.select({ contact: s.agentConversations.contact }).from(s.agentConversations).where(eq(s.agentConversations.id, convId)).limit(1);
  if (!c?.contact) return;
  const email = normEmail(c.contact.match(/[^\s@|]+@[^\s@|]+\.[^\s@|]+/)?.[0]);
  const phone = email ? null : normPhone(c.contact);
  const patch: Partial<Lead> = {};
  if (phone && !lead.phone) patch.phone = phone;
  if (email && !lead.email) patch.email = email;
  if (Object.keys(patch).length) await db.update(s.leads).set(patch).where(eq(s.leads.id, lead.id));
}

/** A site-chat visitor left their contact: create / update the CRM lead with the conversation so far. */
export async function webLeadToCrm(bot: Bot, conv: Conversation, name: string, contact: string, want: string) {
  try {
    const site = await altaBot();
    if (!site || site.id !== bot.id || conv.channel !== "web") return;
    const email = normEmail(contact.match(/[^\s@|]+@[^\s@|]+\.[^\s@|]+/)?.[0]);
    const phone = email ? null : normPhone(contact);
    if (!email && !phone) return;
    const history = await db.select({ role: s.agentMessages.role, body: s.agentMessages.body }).from(s.agentMessages)
      .where(eq(s.agentMessages.conversationId, conv.id)).orderBy(s.agentMessages.createdAt).limit(30);
    const transcript = history.map((m) => `${m.role === "user" ? "👤" : "🤖"} ${m.body}`).join("\n").slice(0, 3500);
    await captureLead({
      name: name || contact, phone, email, source: "site_chat", channel: "site",
      message: `${want ? `Ինչ է ուզում՝ ${want}\n\n` : ""}Զրույցը ALTA օգնականի հետ՝\n${transcript}`,
    }, { notify: true, autoReply: false }); // the assistant already answered: no CRM "welcome" on top
  } catch (e) { console.error("[agent→crm] web lead", e); }
}
