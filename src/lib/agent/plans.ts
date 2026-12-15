/**
 * ALTA Agent plans. Prices are monthly, in AMD. The first month of any plan is free (trial),
 * ALTA Academy's own assistants (`internal`, or owned by an admin) never pay and have no limits.
 *
 * Market check (Dec 2026): Boei from $19, Chatbase Hobby ~$32–40, Tidio/Kommunicate $40–50,
 * most small-business AI chatbots $19–59 at entry. Our prices sit at the low end, for the Armenian market.
 */
export type PlanId = "start" | "business" | "pro";
export type AgentChannel = "web" | "telegram" | "whatsapp" | "instagram" | "facebook";

export const TRIAL_DAYS = 30;
export const MONTH_DAYS = 30;

export const PLANS: Record<PlanId, { price: number; replies: number; channels: AgentChannel[]; branding: boolean; bots: number }> = {
  start: { price: 9900, replies: 1000, channels: ["web", "telegram"], branding: true, bots: 1 },
  business: { price: 19900, replies: 3000, channels: ["web", "telegram", "whatsapp"], branding: true, bots: 1 },
  pro: { price: 39900, replies: 10000, channels: ["web", "telegram", "whatsapp"], branding: false, bots: 3 },
};
export const PLAN_IDS = Object.keys(PLANS) as PlanId[];
export const isPlan = (x: unknown): x is PlanId => typeof x === "string" && x in PLANS;

export type BotState = "internal" | "trial" | "active" | "expired" | "paused";

type BotLike = { internal: boolean; paused: boolean; trialEndsAt: Date; paidUntil: Date | null };

/** Until when the assistant works (null = forever). */
export function activeUntil(b: BotLike): Date | null {
  if (b.internal) return null;
  const paid = b.paidUntil?.getTime() ?? 0;
  return new Date(Math.max(paid, b.trialEndsAt.getTime()));
}

export function botState(b: BotLike, now = Date.now()): BotState {
  if (b.internal) return "internal";
  if (b.paused) return "paused";
  if (b.paidUntil && b.paidUntil.getTime() > now) return "active";
  if (b.trialEndsAt.getTime() > now) return "trial";
  return "expired";
}
export const botWorks = (b: BotLike) => ["internal", "trial", "active"].includes(botState(b));

export const monthKey = (d = new Date()) => d.toISOString().slice(0, 7);
export function repliesLeft(b: BotLike & { plan: string; usageMonth: string; usageCount: number }) {
  if (b.internal) return Infinity;
  const lim = PLANS[isPlan(b.plan) ? b.plan : "start"].replies;
  return b.usageMonth === monthKey() ? Math.max(0, lim - b.usageCount) : lim;
}
export function channelAllowed(b: { internal: boolean; plan: string }, ch: AgentChannel) {
  return b.internal || PLANS[isPlan(b.plan) ? b.plan : "start"].channels.includes(ch);
}
