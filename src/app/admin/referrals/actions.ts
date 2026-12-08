"use server";
import { revalidatePath, revalidateTag } from "next/cache";
import { db, s } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { str, num, bool } from "@/lib/validate";
import type { ActionResult } from "@/components/ActionForm";
import { adminAdjust, adminCloseWithdrawal, adminRevealCard, adminSetBonus } from "@/lib/referral";

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const back = () => revalidatePath("/admin/referrals");

export async function saveReferralSettings(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireAdmin();
  const value = {
    enabled: bool(fd, "enabled"),
    percent: clamp(Math.round(num(fd, "percent", 2) * 10) / 10, 0, 30),
    holdDays: clamp(Math.round(num(fd, "holdDays", 14)), 0, 90),
    minLessons: clamp(Math.round(num(fd, "minLessons", 4)), 0, 40),
    minWithdraw: clamp(Math.round(num(fd, "minWithdraw", 5000)), 1000, 1_000_000),
    withdrawEnabled: bool(fd, "withdrawEnabled"),
    withdrawEveryDays: clamp(Math.round(num(fd, "withdrawEveryDays", 30)), 0, 365),
    monthlyCap: clamp(Math.round(num(fd, "monthlyCap", 10)), 0, 1000),
  };
  const me = await requireAdmin();
  await db.insert(s.settings).values({ key: "referral", value }).onConflictDoUpdate({ target: s.settings.key, set: { value } });
  await db.insert(s.auditLog).values({ actorId: me.id, action: "referral.settings", target: "referral", meta: value });
  revalidateTag("settings");
  revalidatePath("/", "layout");
  return { ok: true, message: "Պահպանված է։ Նոր տոկոսը կիրառվում է միայն նոր վճարումների նկատմամբ։" };
}

export async function closeWithdrawalAction(fd: FormData) {
  const me = await requireAdmin();
  const action = str(fd, "action") === "paid" ? "paid" : "reject";
  await adminCloseWithdrawal(me.id, str(fd, "id"), action, str(fd, "note").slice(0, 300));
  back();
}

export async function revealCardAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const me = await requireAdmin();
  const card = await adminRevealCard(me.id, str(fd, "id"));
  if (!card) return { error: "Քարտի համարը հասանելի չէ (հայտը փակված է)" };
  return { ok: true, message: card.replace(/(\d{4})(?=\d)/g, "$1 ") };
}

export async function bonusAction(fd: FormData) {
  const me = await requireAdmin();
  const a = str(fd, "action");
  if (a === "release" || a === "cancel" || a === "hold") await adminSetBonus(me.id, str(fd, "id"), a);
  back();
}

export async function adjustAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const me = await requireAdmin();
  const okk = await adminAdjust(me.id, str(fd, "userId"), num(fd, "amount"), str(fd, "note"));
  if (!okk) return { error: "Լրացրեք գումարը (± ֏) և պատճառը" };
  back();
  return { ok: true, message: "Ճշգրտումը գրանցված է" };
}
