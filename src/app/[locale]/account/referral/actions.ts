"use server";
import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { and, eq, gt, sql } from "drizzle-orm";
import { db, s } from "@/db";
import { getSession } from "@/lib/auth";
import { fmt, getDict, isLocale } from "@/lib/i18n";
import { money } from "@/lib/format";
import { str, num } from "@/lib/validate";
import type { ActionResult } from "@/components/ActionForm";
import { applyToTuition, attachReferral, cancelWithdrawal, confirmWithdrawal, hashOf, refCfg, requestWithdrawal } from "@/lib/referral";

const loc = (fd: FormData) => { const l = str(fd, "locale"); return isLocale(l) ? l : "hy"; };
const done = (l: string) => revalidatePath(`/${l}/account/referral`);

async function errText(l: string, key: string) {
  const t = getDict(l).referral;
  const cfg = await refCfg();
  return fmt((t.err as Record<string, string>)[key] ?? getDict(l).common.error, { days: cfg.withdrawEveryDays });
}

/** At most 10 code attempts per hour per account: stops guessing other people's codes. */
async function tooManyAttempts(userId: string) {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(s.auditLog)
    .where(and(eq(s.auditLog.actorId, userId), eq(s.auditLog.action, "referral.attach.try"), gt(s.auditLog.createdAt, new Date(Date.now() - 3600_000))));
  return (r?.n ?? 0) >= 10;
}

export async function attachCodeAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const l = loc(fd);
  const sess = await getSession();
  if (!sess) return { error: getDict(l).auth.loginTitle };
  if (await tooManyAttempts(sess.uid)) return { error: await errText(l, "attempts") };
  await db.insert(s.auditLog).values({ actorId: sess.uid, action: "referral.attach.try", target: sess.uid });
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "";
  const r = await attachReferral(sess.uid, str(fd, "code"), { device: (await cookies()).get("lg_dev")?.value ?? null, ipHash: ip ? hashOf(`ip|${ip}`) : null });
  if ("error" in r) return { error: await errText(l, r.error) };
  done(l); revalidatePath(`/${l}/account`);
  return { ok: true, message: getDict(l).referral.attachDone };
}

export async function applyBonusAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const l = loc(fd);
  const sess = await getSession();
  if (!sess) return { error: getDict(l).auth.loginTitle };
  const r = await applyToTuition(sess.uid, str(fd, "applicationId"), num(fd, "amount"), l);
  if ("error" in r) return { error: await errText(l, r.error) };
  done(l); revalidatePath(`/${l}/account`);
  return { ok: true, message: fmt(getDict(l).referral.applyDone, { amount: money(r.amount, l) }) };
}

export async function withdrawRequestAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const l = loc(fd);
  const sess = await getSession();
  if (!sess) return { error: getDict(l).auth.loginTitle };
  const r = await requestWithdrawal(sess.uid, { amount: num(fd, "amount"), holder: str(fd, "holder"), card: str(fd, "card") });
  if ("error" in r) return { error: await errText(l, r.error) };
  done(l);
  return { ok: true };
}

export async function withdrawConfirmAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const l = loc(fd);
  const sess = await getSession();
  if (!sess) return { error: getDict(l).auth.loginTitle };
  const r = await confirmWithdrawal(sess.uid, str(fd, "id"), str(fd, "code"));
  done(l);
  if ("error" in r) return { error: await errText(l, r.error) };
  return { ok: true, message: getDict(l).referral.withdrawSent };
}

export async function withdrawCancelAction(fd: FormData) {
  const l = loc(fd);
  const sess = await getSession();
  if (!sess) return;
  await cancelWithdrawal(sess.uid, str(fd, "id"));
  done(l);
}
