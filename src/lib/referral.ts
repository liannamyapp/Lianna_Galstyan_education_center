import "server-only";
/**
 * Referral programme ("Invite a friend") — all money logic lives here, on the server only.
 *
 * Principles
 *  - A bonus is earned only from a REAL, confirmed payment of an invited learner (registration alone gives nothing).
 *  - It first waits (hold days + lessons attended) and only then becomes available; a refund cancels it.
 *  - The balance is never stored as a number: it is always the sum of bonus rows and money moves (an append-only ledger).
 *  - Every operation that spends the balance runs in a transaction under a per-user lock, so two clicks or two tabs
 *    can never spend the same money twice.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gt, inArray, lte, ne, or, sql } from "drizzle-orm";
import { db, s } from "@/db";
import { getSettings, type SiteSettings } from "@/lib/settings";
import { addMonths, billing } from "@/lib/billing";
import { notifyStudent } from "@/lib/notify";
import { emailHtml, sendMail } from "@/lib/mail";
import { notifyAdminWhatsApp } from "@/lib/whatsapp";
import { fmt, getDict, isLocale } from "@/lib/i18n";
import { money } from "@/lib/format";
import { siteUrl } from "@/lib/seo";

export type RefCfg = SiteSettings["referral"];
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const DAY = 86_400_000;
const CODE_TTL = 10 * 60_000;
const ATTENDED = ["P", "L", "R"]; // present, late, watched the recording (counts as attended, contract 7.1)
/** Payment methods that are real money received (BONUS is a discount, TEST is the admin's test button). */
const REAL = ["CARD", "IDRAM", "CASH"] as const;

export async function refCfg(): Promise<RefCfg> { return (await getSettings()).referral; }

/* ───────────── small helpers ───────────── */

const secret = () => process.env.REFERRAL_SECRET || process.env.AUTH_SECRET || "dev-secret-change-me";
export const hashOf = (v: string) => createHash("sha256").update(`${secret()}|${v}`).digest("hex");
export const normPhone = (p: string | null | undefined) => {
  let d = (p || "").replace(/\D/g, "");
  if (d.startsWith("0") && d.length === 9) d = "374" + d.slice(1);
  return d.length >= 8 ? d : "";
};
const normName = (n: string | null | undefined) => (n || "").toLowerCase().replace(/\s+/g, " ").trim();
async function lockUser(tx: Tx, userId: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"referral:" + userId}))`);
}
async function audit(actorId: string | null, action: string, target: string, meta: Record<string, unknown> = {}, tx: Tx | typeof db = db) {
  try { await tx.insert(s.auditLog).values({ actorId, action, target, meta }); } catch (e) { console.error("[audit]", e); }
}

/** Card numbers are encrypted at rest (AES-256-GCM) and erased as soon as the withdrawal is closed. */
function key() { return createHash("sha256").update(`card|${secret()}`).digest(); }
function encrypt(plain: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), data].map((b) => b.toString("base64")).join(".");
}
function decrypt(enc: string) {
  const [iv, tag, data] = enc.split(".").map((x) => Buffer.from(x, "base64"));
  const d = createDecipheriv("aes-256-gcm", key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(data), d.final()]).toString("utf8");
}
/** Luhn check: catches a mistyped card number before the academy tries to send money to it. */
export function cardValid(num: string) {
  const d = num.replace(/\D/g, "");
  if (d.length < 13 || d.length > 19) return false;
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
  }
  return sum % 10 === 0;
}
/** One-way fingerprint of who paid (Idram wallet / masked card + holder), to notice the same payer on both sides. */
function payerKey(data: unknown): string | null {
  const d = (data ?? {}) as Record<string, unknown>;
  const raw = d.payer ?? (d.CardNumber ? `${d.CardNumber}|${String(d.ClientName ?? "").toLowerCase()}` : null);
  return raw ? hashOf(`payer|${raw}`) : null;
}
const codeHash = (moveId: string, code: string) => hashOf(`wd|${moveId}|${code}`);

/* ───────────── who may invite, codes ───────────── */

/** Only real learners (at least one confirmed payment, not blocked) take part as inviters. */
export async function isEligible(userId: string) {
  const [u] = await db.select({ role: s.users.role, blockedAt: s.users.blockedAt }).from(s.users).where(eq(s.users.id, userId)).limit(1);
  if (!u || u.blockedAt || u.role !== "STUDENT") return false;
  const [p] = await db.select({ id: s.payments.id }).from(s.payments)
    .where(and(eq(s.payments.userId, userId), eq(s.payments.status, "PAID"), inArray(s.payments.method, [...REAL]))).limit(1);
  return !!p;
}

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I/L: easy to dictate over the phone
export const normCode = (c: string) => c.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 20);

/** The learner's code; created the first time an eligible learner opens the page. */
export async function ensureCode(userId: string): Promise<string | null> {
  const [u] = await db.select({ code: s.users.referralCode }).from(s.users).where(eq(s.users.id, userId)).limit(1);
  if (u?.code) return u.code;
  if (!(await isEligible(userId))) return null;
  for (let i = 0; i < 6; i++) {
    const code = "ALTA-" + Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
    try {
      const [r] = await db.update(s.users).set({ referralCode: code }).where(and(eq(s.users.id, userId), sql`${s.users.referralCode} is null`)).returning({ code: s.users.referralCode });
      if (r) return r.code;
      const [again] = await db.select({ code: s.users.referralCode }).from(s.users).where(eq(s.users.id, userId)).limit(1);
      return again?.code ?? null;
    } catch { /* unique clash: try another code */ }
  }
  return null;
}

/** Is this a working invitation code? (checked before an account is created, so a typo can be fixed) */
export async function codeIsValid(rawCode: string) {
  const code = normCode(rawCode);
  if (code.length < 6 || !(await refCfg()).enabled) return false;
  const [ref] = await db.select({ id: s.users.id, blockedAt: s.users.blockedAt }).from(s.users).where(eq(s.users.referralCode, code)).limit(1);
  return !!ref && !ref.blockedAt && (await isEligible(ref.id));
}

export type AttachError = "off" | "invalid" | "self" | "already" | "paid";
/**
 * Links an invitation code to a new learner. Allowed once, and only before their first payment.
 * Hard rules reject; softer signals (same device / same network as the inviter) are only remembered as flags.
 */
export async function attachReferral(userId: string, rawCode: string, ctx: { device?: string | null; ipHash?: string | null } = {}): Promise<{ ok: true } | { error: AttachError }> {
  const cfg = await refCfg();
  if (!cfg.enabled) return { error: "off" };
  const code = normCode(rawCode);
  if (code.length < 6) return { error: "invalid" };
  const [me] = await db.select().from(s.users).where(eq(s.users.id, userId)).limit(1);
  if (!me) return { error: "invalid" };
  if (me.referredById) return { error: "already" };
  const [paid] = await db.select({ id: s.payments.id }).from(s.payments).where(and(eq(s.payments.userId, userId), eq(s.payments.status, "PAID"))).limit(1);
  if (paid) return { error: "paid" };
  const [ref] = await db.select().from(s.users).where(eq(s.users.referralCode, code)).limit(1);
  if (!ref || ref.blockedAt || !(await isEligible(ref.id))) return { error: "invalid" };
  // the same person on both sides
  if (ref.id === me.id || ref.email === me.email) return { error: "self" };
  if (normPhone(ref.phone) && normPhone(ref.phone) === normPhone(me.phone)) return { error: "self" };
  if (ref.birthDate && me.birthDate && ref.birthDate === me.birthDate && normName(ref.name) === normName(me.name)) return { error: "self" };

  const flags: string[] = [];
  const device = ctx.device ?? me.signupDevice;
  const ipHash = ctx.ipHash ?? me.signupIpHash;
  if (device && device === ref.signupDevice) flags.push("same_device");
  if (ipHash && ipHash === ref.signupIpHash) flags.push("same_network");
  const [r] = await db.update(s.users).set({ referredById: ref.id, referredAt: new Date(), referralFlags: flags })
    .where(and(eq(s.users.id, me.id), sql`${s.users.referredById} is null`)).returning({ id: s.users.id });
  if (!r) return { error: "already" };
  await audit(me.id, "referral.attach", me.id, { referrerId: ref.id, code, flags });
  return { ok: true };
}

/* ───────────── earning ───────────── */

/**
 * Called after a payment is confirmed. Idempotent (a unique index allows one bonus per payment part).
 * A payment that covers several months (full course, or a cash payment for 3 months) is split into monthly parts
 * that unlock one month after another, so a later refund of unused months simply cancels the parts still waiting.
 */
export async function accrueForPayment(paymentId: string) {
  try {
    const cfg = await refCfg();
    if (!cfg.enabled || cfg.percent <= 0) return;
    const [p] = await db.select().from(s.payments).where(eq(s.payments.id, paymentId)).limit(1);
    if (!p || p.status !== "PAID" || !(REAL as readonly string[]).includes(p.method)) return;
    const [me] = await db.select().from(s.users).where(eq(s.users.id, p.userId)).limit(1);
    if (!me?.referredById) return;
    const [ref] = await db.select().from(s.users).where(eq(s.users.id, me.referredById)).limit(1);
    if (!ref || ref.blockedAt) return;

    const total = Math.floor((p.amount * cfg.percent) / 100);
    if (total <= 0) return;
    const app = p.applicationId ? (await db.select().from(s.applications).where(eq(s.applications.id, p.applicationId)).limit(1))[0] : undefined;
    const months = Math.max(1, app?.months ?? 1);
    const monthly = app?.monthlyAmount ?? 0;
    const parts = app?.plan === "full" ? months : monthly > 0 ? Math.min(months, Math.max(1, Math.round(p.amount / monthly))) : 1;

    // checks that freeze or cancel the bonus
    let status: "PENDING" | "HELD" | "CANCELLED" = "PENDING";
    let reason: string | null = null;
    if (me.birthDate && ref.birthDate && me.birthDate === ref.birthDate && normName(me.name) === normName(ref.name)) { status = "CANCELLED"; reason = "same_person"; }
    if (status === "PENDING") {
      const mine = payerKey(p.providerData);
      if (mine) {
        const theirs = await db.select({ d: s.payments.providerData }).from(s.payments).where(and(eq(s.payments.userId, ref.id), eq(s.payments.status, "PAID")));
        if (theirs.some((x) => payerKey(x.d) === mine)) { status = "HELD"; reason = "same_payer"; }
      }
    }
    if (status === "PENDING" && me.referralFlags.length) { status = "HELD"; reason = me.referralFlags.join(","); }
    if (status === "PENDING" && cfg.monthlyCap > 0) {
      // how many different invited learners started paying in the last 30 days (excluding this one)
      const fresh = await db.select({ id: s.referralBonuses.referredId }).from(s.referralBonuses)
        .where(and(eq(s.referralBonuses.referrerId, ref.id), gt(s.referralBonuses.createdAt, new Date(Date.now() - 30 * DAY)), ne(s.referralBonuses.referredId, me.id)))
        .groupBy(s.referralBonuses.referredId);
      const [before] = await db.select({ id: s.referralBonuses.id }).from(s.referralBonuses).where(and(eq(s.referralBonuses.referrerId, ref.id), eq(s.referralBonuses.referredId, me.id))).limit(1);
      if (!before && fresh.length >= cfg.monthlyCap) { status = "HELD"; reason = "monthly_cap"; }
    }

    const paidAt = p.paidAt ?? new Date();
    const base = Math.floor(total / parts);
    const rows = Array.from({ length: parts }, (_, i) => ({
      referrerId: ref.id, referredId: me.id, paymentId: p.id, applicationId: p.applicationId,
      part: i + 1, parts, amount: i === parts - 1 ? total - base * (parts - 1) : base, percent: cfg.percent,
      status, reason, minLessons: cfg.minLessons,
      unlockAt: new Date(addMonths(paidAt, i).getTime() + cfg.holdDays * DAY),
      closedAt: status === "CANCELLED" ? new Date() : null,
    })).filter((r) => r.amount > 0);
    const created = await db.insert(s.referralBonuses).values(rows).onConflictDoNothing().returning({ id: s.referralBonuses.id });
    if (!created.length) return; // already accrued earlier (repeated bank notification)
    await audit(null, "referral.accrue", p.id, { referrerId: ref.id, referredId: me.id, total, parts, status, reason });

    if (status !== "CANCELLED") {
      const l = isLocale(ref.locale) ? ref.locale : "hy";
      const t = getDict(l).referral;
      await notifyStudent(ref, t.mailEarnedSubject, [fmt(t.mailEarnedBody, { amount: money(total, l), name: firstName(me.name), days: cfg.holdDays, lessons: cfg.minLessons })], { label: t.mailOpen, url: `${siteUrl()}/${l}/account/referral` });
    }
    if (status === "HELD") {
      const st = await getSettings();
      await sendMail(st.adminEmail, `Ռեֆերալ բոնուսը սառեցված է ստուգման համար`, emailHtml("Ռեֆերալ բոնուս՝ ստուգում", [`Հրավիրող՝ ${ref.name} (${ref.email})`, `Հրավիրված՝ ${me.name} (${me.email})`, `Գումար՝ ${money(total)} · Պատճառ՝ ${reasonHy(reason)}`], { label: "Բացել", url: `${siteUrl()}/admin/referrals` }));
    }
  } catch (e) { console.error("[referral] accrue", e); }
}

const firstName = (n: string) => n.split(/\s+/)[0] || n;
export const reasonHy = (r: string | null | undefined) => (r ?? "").split(",").map((x) => ({
  same_person: "նույն անձն է (անուն + ծննդյան ամսաթիվ)", same_payer: "նույն վճարողը (քարտ / Idram)", same_device: "նույն սարքը", same_network: "նույն ցանցը (IP)",
  monthly_cap: "ամսական սահմանաչափը գերազանցված է", refund: "վճարը վերադարձվել է", app_cancelled: "ուսուցումը դադարեցվել է", admin: "ադմինի որոշում", blocked: "հաշիվն արգելափակված է",
}[x] ?? x)).filter(Boolean).join(", ");

/** Turns waiting bonuses into available money (daily cron, and lazily when the learner opens the page). */
export async function releaseDue(referrerId?: string) {
  const now = new Date();
  const due = await db.select().from(s.referralBonuses)
    .where(and(eq(s.referralBonuses.status, "PENDING"), lte(s.referralBonuses.unlockAt, now), ...(referrerId ? [eq(s.referralBonuses.referrerId, referrerId)] : [])))
    .limit(500);
  const released = new Map<string, number>();
  for (const b of due) {
    const [p] = await db.select({ status: s.payments.status }).from(s.payments).where(eq(s.payments.id, b.paymentId)).limit(1);
    const app = b.applicationId ? (await db.select({ status: s.applications.status }).from(s.applications).where(eq(s.applications.id, b.applicationId)).limit(1))[0] : undefined;
    const [who] = await db.select({ blockedAt: s.users.blockedAt }).from(s.users).where(eq(s.users.id, b.referredId)).limit(1);
    if (!p || p.status !== "PAID") { await close(b.id, "CANCELLED", "refund"); continue; }
    if (app && ["CANCELLED", "REJECTED"].includes(app.status)) { await close(b.id, "CANCELLED", "app_cancelled"); continue; }
    if (!who || who.blockedAt) { await db.update(s.referralBonuses).set({ status: "HELD", reason: "blocked" }).where(and(eq(s.referralBonuses.id, b.id), eq(s.referralBonuses.status, "PENDING"))); continue; }
    if (b.minLessons > 0 && (await attendedLessons(b.referredId, b.applicationId)) < b.minLessons) continue; // checked again tomorrow
    const [r] = await db.update(s.referralBonuses).set({ status: "AVAILABLE", availableAt: now }).where(and(eq(s.referralBonuses.id, b.id), eq(s.referralBonuses.status, "PENDING"))).returning({ amount: s.referralBonuses.amount });
    if (r) released.set(b.referrerId, (released.get(b.referrerId) ?? 0) + r.amount);
  }
  for (const [uid, amount] of released) {
    const [u] = await db.select().from(s.users).where(eq(s.users.id, uid)).limit(1);
    if (!u) continue;
    const l = isLocale(u.locale) ? u.locale : "hy";
    const t = getDict(l).referral;
    await notifyStudent(u, t.mailAvailableSubject, [fmt(t.mailAvailableBody, { amount: money(amount, l) })], { label: t.mailOpen, url: `${siteUrl()}/${l}/account/referral` });
  }
  return released.size;
}
async function close(id: string, status: "CANCELLED" | "REVERSED", reason: string) {
  await db.update(s.referralBonuses).set({ status, reason, closedAt: new Date() }).where(eq(s.referralBonuses.id, id));
}

/** Lessons the invited learner actually attended (present, late, or watched the recording). */
export async function attendedLessons(userId: string, applicationId: string | null) {
  const apps = applicationId ? [applicationId] : (await db.select({ id: s.applications.id }).from(s.applications).where(eq(s.applications.userId, userId))).map((a) => a.id);
  if (!apps.length) return 0;
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(s.attendance).where(and(inArray(s.attendance.applicationId, apps), inArray(s.attendance.status, ATTENDED)));
  return r?.n ?? 0;
}

/** A refunded payment: waiting bonuses are cancelled, already available ones are taken back (the balance may go below zero). */
export async function reverseForPayment(paymentId: string) {
  try {
    const now = new Date();
    await db.update(s.referralBonuses).set({ status: "CANCELLED", reason: "refund", closedAt: now })
      .where(and(eq(s.referralBonuses.paymentId, paymentId), inArray(s.referralBonuses.status, ["PENDING", "HELD"])));
    const reversed = await db.update(s.referralBonuses).set({ status: "REVERSED", reason: "refund", closedAt: now })
      .where(and(eq(s.referralBonuses.paymentId, paymentId), eq(s.referralBonuses.status, "AVAILABLE"))).returning();
    // a refunded bonus discount returns to the learner's balance
    await db.update(s.referralMoves).set({ status: "REJECTED", note: "refund", processedAt: now })
      .where(and(eq(s.referralMoves.paymentId, paymentId), eq(s.referralMoves.kind, "APPLY"), eq(s.referralMoves.status, "DONE")));
    if (reversed.length) {
      await audit(null, "referral.reverse", paymentId, { bonuses: reversed.map((b) => b.id) });
      const [u] = await db.select().from(s.users).where(eq(s.users.id, reversed[0].referrerId)).limit(1);
      if (u) {
        const l = isLocale(u.locale) ? u.locale : "hy";
        const t = getDict(l).referral;
        await notifyStudent(u, t.mailReversedSubject, [fmt(t.mailReversedBody, { amount: money(reversed.reduce((n, b) => n + b.amount, 0), l) })], { label: t.mailOpen, url: `${siteUrl()}/${l}/account/referral` });
      }
    }
  } catch (e) { console.error("[referral] reverse", e); }
}

/* ───────────── balance ───────────── */

export type Balance = { pending: number; held: number; available: number; earned: number; applied: number; withdrawn: number; reserved: number };

const liveMove = (now: Date) => or(inArray(s.referralMoves.status, ["PENDING", "DONE"]), and(eq(s.referralMoves.status, "CODE"), gt(s.referralMoves.codeExpiresAt, now)));

export async function balanceOf(userId: string, tx: Tx | typeof db = db): Promise<Balance> {
  const now = new Date();
  const bon = await tx.select({ status: s.referralBonuses.status, n: sql<number>`coalesce(sum(${s.referralBonuses.amount}),0)::int` })
    .from(s.referralBonuses).where(eq(s.referralBonuses.referrerId, userId)).groupBy(s.referralBonuses.status);
  const mv = await tx.select({ kind: s.referralMoves.kind, status: s.referralMoves.status, n: sql<number>`coalesce(sum(${s.referralMoves.amount}),0)::int` })
    .from(s.referralMoves).where(and(eq(s.referralMoves.userId, userId), liveMove(now))).groupBy(s.referralMoves.kind, s.referralMoves.status);
  const by = (st: string) => bon.find((b) => b.status === st)?.n ?? 0;
  const moves = mv.reduce((n, m) => n + m.n, 0);
  const sumKind = (k: string, sts: string[]) => -mv.filter((m) => m.kind === k && sts.includes(m.status)).reduce((n, m) => n + m.n, 0);
  return {
    pending: by("PENDING"), held: by("HELD"), available: by("AVAILABLE") + moves, earned: by("AVAILABLE"),
    applied: sumKind("APPLY", ["DONE"]), withdrawn: sumKind("WITHDRAW", ["DONE"]), reserved: sumKind("WITHDRAW", ["PENDING", "CODE"]),
  };
}

/* ───────────── spending ───────────── */

export type SpendError = "off" | "amount" | "balance" | "app" | "min" | "wait" | "open" | "card" | "holder" | "code" | "expired" | "tries";

/** Lowers the next instalment of an active course by part of the available balance. */
export async function applyToTuition(userId: string, applicationId: string, rawAmount: number, locale: string): Promise<{ ok: true; amount: number } | { error: SpendError }> {
  const cfg = await refCfg();
  if (!cfg.enabled) return { error: "off" };
  const amount = Math.floor(rawAmount);
  if (!Number.isFinite(amount) || amount < 1) return { error: "amount" };
  const st = await getSettings();
  const t = getDict(locale).referral;
  return db.transaction(async (tx) => {
    await lockUser(tx, userId);
    const app = await tx.query.applications.findFirst({ where: and(eq(s.applications.id, applicationId), eq(s.applications.userId, userId)), with: { course: true, group: true, payments: true } });
    if (!app || app.status !== "PAID") return { error: "app" as const };
    const b = billing(app, app.course, app.group?.startDate, app.payments, st.payments);
    if (!b.next) return { error: "app" as const };
    const bal = await balanceOf(userId, tx);
    if (amount > bal.available) return { error: "balance" as const };
    if (amount > b.next.amount) return { error: "amount" as const };
    const now = new Date();
    const [pay] = await tx.insert(s.payments).values({
      userId, applicationId: app.id, amount, method: "BONUS", status: "PAID", paidAt: now, providerRef: "REFERRAL",
      description: `${app.course.code} · ${t.discountDescription}`,
    }).returning();
    const [mv] = await tx.insert(s.referralMoves).values({ userId, kind: "APPLY", amount: -amount, status: "DONE", paymentId: pay.id, processedAt: now }).returning();
    await audit(userId, "referral.apply", mv.id, { amount, applicationId: app.id, paymentId: pay.id }, tx);
    return { ok: true as const, amount };
  });
}

/** Step 1 of a withdrawal: checks everything, keeps the card encrypted and e-mails a 6-digit confirmation code. */
export async function requestWithdrawal(userId: string, input: { amount: number; holder: string; card: string }): Promise<{ ok: true; id: string } | { error: SpendError }> {
  const cfg = await refCfg();
  if (!cfg.enabled || !cfg.withdrawEnabled) return { error: "off" };
  const amount = Math.floor(input.amount);
  const holder = input.holder.replace(/\s+/g, " ").trim().slice(0, 80);
  const card = input.card.replace(/\D/g, "");
  if (!Number.isFinite(amount) || amount < cfg.minWithdraw) return { error: "min" };
  if (holder.length < 3 || !/^[\p{L} .'-]+$/u.test(holder)) return { error: "holder" };
  if (!cardValid(card)) return { error: "card" };
  const code = String(randomInt(100000, 1000000));
  const res = await db.transaction(async (tx) => {
    await lockUser(tx, userId);
    const now = new Date();
    const open = await tx.select({ id: s.referralMoves.id }).from(s.referralMoves)
      .where(and(eq(s.referralMoves.userId, userId), eq(s.referralMoves.kind, "WITHDRAW"), or(eq(s.referralMoves.status, "PENDING"), and(eq(s.referralMoves.status, "CODE"), gt(s.referralMoves.codeExpiresAt, now))))).limit(1);
    if (open.length) return { error: "open" as const };
    if (cfg.withdrawEveryDays > 0) {
      const recent = await tx.select({ id: s.referralMoves.id }).from(s.referralMoves)
        .where(and(eq(s.referralMoves.userId, userId), eq(s.referralMoves.kind, "WITHDRAW"), eq(s.referralMoves.status, "DONE"), gt(s.referralMoves.createdAt, new Date(Date.now() - cfg.withdrawEveryDays * DAY)))).limit(1);
      if (recent.length) return { error: "wait" as const };
    }
    const bal = await balanceOf(userId, tx);
    if (amount > bal.available) return { error: "balance" as const };
    const id = crypto.randomUUID();
    await tx.insert(s.referralMoves).values({
      id, userId, kind: "WITHDRAW", amount: -amount, status: "CODE",
      cardHolder: holder, cardLast4: card.slice(-4), cardEnc: encrypt(card),
      codeHash: codeHash(id, code), codeExpiresAt: new Date(now.getTime() + CODE_TTL),
    });
    await audit(userId, "referral.withdraw.request", id, { amount, last4: card.slice(-4) }, tx);
    return { ok: true as const, id };
  });
  if ("ok" in res) {
    const [u] = await db.select().from(s.users).where(eq(s.users.id, userId)).limit(1);
    const l = isLocale(u.locale) ? u.locale : "hy";
    const t = getDict(l).referral;
    await sendMail(u.email, t.mailCodeSubject, emailHtml(t.mailCodeSubject, [fmt(t.mailCodeBody, { amount: money(amount, l), last4: card.slice(-4) }), `<b style="font-size:28px;letter-spacing:6px">${code}</b>`, t.mailCodeWarn]));
  }
  return res;
}

/** Step 2: the code from the e-mail. Five wrong tries cancel the request. */
export async function confirmWithdrawal(userId: string, moveId: string, code: string): Promise<{ ok: true } | { error: SpendError }> {
  const res = await db.transaction(async (tx) => {
    await lockUser(tx, userId);
    const [m] = await tx.select().from(s.referralMoves).where(and(eq(s.referralMoves.id, moveId), eq(s.referralMoves.userId, userId), eq(s.referralMoves.kind, "WITHDRAW"))).limit(1);
    if (!m || m.status !== "CODE") return { error: "code" as const };
    if (!m.codeExpiresAt || m.codeExpiresAt < new Date()) {
      await tx.update(s.referralMoves).set({ status: "REJECTED", note: "code expired", cardEnc: null, codeHash: null }).where(eq(s.referralMoves.id, m.id));
      return { error: "expired" as const };
    }
    const given = Buffer.from(codeHash(m.id, code.replace(/\D/g, "")));
    const ok = m.codeHash ? timingSafeEqual(given, Buffer.from(m.codeHash)) : false;
    if (!ok) {
      const tries = m.codeTries + 1;
      await tx.update(s.referralMoves).set(tries >= 5 ? { codeTries: tries, status: "REJECTED", note: "too many wrong codes", cardEnc: null, codeHash: null } : { codeTries: tries }).where(eq(s.referralMoves.id, m.id));
      return { error: tries >= 5 ? "tries" as const : "code" as const };
    }
    // the balance is checked once more without this request (it is already reserved)
    const bal = await balanceOf(userId, tx);
    if (bal.available < 0) {
      await tx.update(s.referralMoves).set({ status: "REJECTED", note: "balance changed", cardEnc: null, codeHash: null }).where(eq(s.referralMoves.id, m.id));
      return { error: "balance" as const };
    }
    await tx.update(s.referralMoves).set({ status: "PENDING", codeHash: null, codeExpiresAt: null }).where(eq(s.referralMoves.id, m.id));
    await audit(userId, "referral.withdraw.confirm", m.id, { amount: -m.amount }, tx);
    return { ok: true as const, amount: -m.amount };
  });
  if ("ok" in res) {
    const amount = res.amount ?? 0;
    const [u] = await db.select().from(s.users).where(eq(s.users.id, userId)).limit(1);
    const st = await getSettings();
    await sendMail(st.adminEmail, `Բոնուսի դուրսբերման հայտ՝ ${money(amount)}`, emailHtml("Նոր դուրսբերման հայտ", [`${u.name} · ${u.email} · ${u.phone ?? ""}`, `Գումար՝ ${money(amount)}`, "Ստուգեք և փոխանցեք գումարը, ապա նշեք «Վճարված»։"], { label: "Բացել", url: `${siteUrl()}/admin/referrals` }));
    await notifyAdminWhatsApp(`Բոնուսի դուրսբերման հայտ՝ ${money(amount)} · ${u.name}`);
    return { ok: true };
  }
  return res;
}

/** The learner may cancel a request the academy has not paid yet; the money returns to the balance. */
export async function cancelWithdrawal(userId: string, moveId: string) {
  const [r] = await db.update(s.referralMoves).set({ status: "REJECTED", note: "cancelled by the learner", cardEnc: null, codeHash: null, processedAt: new Date() })
    .where(and(eq(s.referralMoves.id, moveId), eq(s.referralMoves.userId, userId), eq(s.referralMoves.kind, "WITHDRAW"), inArray(s.referralMoves.status, ["CODE", "PENDING"]))).returning({ id: s.referralMoves.id });
  if (r) await audit(userId, "referral.withdraw.cancel", moveId);
  return !!r;
}

/* ───────────── academy (admin) ───────────── */

export async function adminCloseWithdrawal(adminId: string, moveId: string, action: "paid" | "reject", note: string) {
  const [m] = await db.update(s.referralMoves).set({
    status: action === "paid" ? "DONE" : "REJECTED", adminNote: note || null, processedBy: adminId, processedAt: new Date(), cardEnc: null,
  }).where(and(eq(s.referralMoves.id, moveId), eq(s.referralMoves.kind, "WITHDRAW"), eq(s.referralMoves.status, "PENDING"))).returning();
  if (!m) return false;
  await audit(adminId, `referral.withdraw.${action}`, moveId, { amount: -m.amount, note });
  const [u] = await db.select().from(s.users).where(eq(s.users.id, m.userId)).limit(1);
  if (u) {
    const l = isLocale(u.locale) ? u.locale : "hy";
    const t = getDict(l).referral;
    const vars = { amount: money(-m.amount, l), last4: m.cardLast4 ?? "", note: note || "—" };
    await notifyStudent(u, action === "paid" ? t.mailPaidSubject : t.mailRejectedSubject, [fmt(action === "paid" ? t.mailPaidBody : t.mailRejectedBody, vars)], { label: t.mailOpen, url: `${siteUrl()}/${l}/account/referral` });
  }
  return true;
}

/** The full card number, shown only to the admin while the request is open; every view is logged. */
export async function adminRevealCard(adminId: string, moveId: string) {
  const [m] = await db.select().from(s.referralMoves).where(and(eq(s.referralMoves.id, moveId), eq(s.referralMoves.status, "PENDING"))).limit(1);
  if (!m?.cardEnc) return null;
  await audit(adminId, "referral.card.view", moveId);
  try { return decrypt(m.cardEnc); } catch { return null; }
}

export async function adminSetBonus(adminId: string, bonusId: string, action: "release" | "cancel" | "hold") {
  const now = new Date();
  const set = action === "release" ? { status: "AVAILABLE" as const, availableAt: now, reason: null }
    : action === "cancel" ? { status: "CANCELLED" as const, reason: "admin", closedAt: now }
    : { status: "HELD" as const, reason: "admin" };
  const from = action === "release" ? ["HELD", "PENDING"] : action === "cancel" ? ["HELD", "PENDING"] : ["PENDING"];
  const [b] = await db.update(s.referralBonuses).set(set).where(and(eq(s.referralBonuses.id, bonusId), inArray(s.referralBonuses.status, from as ("HELD" | "PENDING")[]))).returning();
  if (b) await audit(adminId, `referral.bonus.${action}`, bonusId, { amount: b.amount });
  return !!b;
}

/** Manual ± correction of a learner's balance (with a reason, logged). */
export async function adminAdjust(adminId: string, userId: string, amount: number, note: string) {
  const a = Math.trunc(amount);
  if (!a || Math.abs(a) > 1_000_000 || note.trim().length < 3) return false;
  const [m] = await db.insert(s.referralMoves).values({ userId, kind: "ADJUST", amount: a, status: "DONE", note: note.trim(), processedBy: adminId, processedAt: new Date() }).returning();
  await audit(adminId, "referral.adjust", m.id, { userId, amount: a, note });
  return true;
}

/* ───────────── reading for pages ───────────── */

export async function referralOverview(userId: string) {
  const [bonuses, moves, invited] = await Promise.all([
    db.select().from(s.referralBonuses).where(eq(s.referralBonuses.referrerId, userId)).orderBy(desc(s.referralBonuses.createdAt)).limit(200),
    db.select().from(s.referralMoves).where(eq(s.referralMoves.userId, userId)).orderBy(desc(s.referralMoves.createdAt)).limit(100),
    db.select({ id: s.users.id, name: s.users.name, at: s.users.referredAt }).from(s.users).where(eq(s.users.referredById, userId)).orderBy(desc(s.users.referredAt)).limit(200),
  ]);
  const paidIds = invited.length ? new Set((await db.selectDistinct({ u: s.payments.userId }).from(s.payments)
    .where(and(inArray(s.payments.userId, invited.map((i) => i.id)), eq(s.payments.status, "PAID"), inArray(s.payments.method, [...REAL])))).map((x) => x.u)) : new Set<string>();
  const people = invited.map((i) => {
    const mine = bonuses.filter((b) => b.referredId === i.id);
    const stage = !paidIds.has(i.id) ? "registered" : mine.some((b) => b.status === "AVAILABLE") ? "confirmed" : "paid";
    return { id: i.id, name: maskName(i.name), at: i.at, stage, earned: mine.filter((b) => ["AVAILABLE", "PENDING", "HELD"].includes(b.status)).reduce((n, b) => n + b.amount, 0) };
  });
  return { bonuses, moves, people, names: new Map(invited.map((i) => [i.id, maskName(i.name)])) };
}

/** "Անի Մարտիրոսյան" → "Ա*** Մ." — invited people's names are never fully shown to the inviter. */
export function maskName(n: string) {
  const [a = "", b = ""] = n.trim().split(/\s+/);
  return `${a.slice(0, 1)}***${b ? ` ${b.slice(0, 1)}.` : ""}`;
}
