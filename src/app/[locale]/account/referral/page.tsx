import type { Metadata } from "next";
import Link from "next/link";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db, s } from "@/db";
import { requireUser } from "@/lib/auth";
import { fmt, getDict, tr, type Locale } from "@/lib/i18n";
import { money, date, dateShort } from "@/lib/format";
import { getSettings } from "@/lib/settings";
import { billing } from "@/lib/billing";
import { siteUrl } from "@/lib/seo";
import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/SubmitButton";
import { ShareInvite } from "@/components/ShareInvite";
import { Icon } from "@/components/Icon";
import { balanceOf, ensureCode, maskName, referralOverview, releaseDue } from "@/lib/referral";
import { applyBonusAction, attachCodeAction, withdrawCancelAction, withdrawConfirmAction, withdrawRequestAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false } };

const bonusTone: Record<string, string> = { PENDING: "bg-[#fbf2dd] text-[#7a5a12]", HELD: "bg-[#eef0f3] text-[#4b5563]", AVAILABLE: "bg-[#e3f1e6] text-[#1f5f33]", CANCELLED: "bg-[#eef0f3] text-[#6b7280]", REVERSED: "bg-[#fbefeb] text-[#8a2f1d]" };
const moveTone: Record<string, string> = { CODE: "bg-[#fbf2dd] text-[#7a5a12]", PENDING: "bg-[#fbf2dd] text-[#7a5a12]", DONE: "bg-[#e3f1e6] text-[#1f5f33]", REJECTED: "bg-[#eef0f3] text-[#6b7280]" };
const stageTone: Record<string, string> = { registered: "bg-[#eef0f3] text-[#4b5563]", paid: "bg-[#fbf2dd] text-[#7a5a12]", confirmed: "bg-[#e3f1e6] text-[#1f5f33]" };

export default async function ReferralPage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const user = await requireUser(locale);
  const t = getDict(locale);
  const r = t.referral;
  const st = await getSettings();
  const cfg = st.referral;

  await releaseDue(user.id); // bonuses whose waiting time is over become available right away
  const [code, bal, ov, apps, myPaid, inviter] = await Promise.all([
    ensureCode(user.id),
    balanceOf(user.id),
    referralOverview(user.id),
    db.query.applications.findMany({ where: and(eq(s.applications.userId, user.id), eq(s.applications.status, "PAID")), with: { course: true, group: true, payments: true }, orderBy: [desc(s.applications.createdAt)] }),
    db.select({ id: s.payments.id }).from(s.payments).where(and(eq(s.payments.userId, user.id), eq(s.payments.status, "PAID"), inArray(s.payments.method, ["CARD", "IDRAM", "CASH"]))).limit(1),
    user.referredById ? db.select({ name: s.users.name }).from(s.users).where(eq(s.users.id, user.referredById)).limit(1) : Promise.resolve([]),
  ]);
  const link = code ? `${siteUrl()}/${locale}/register?invite=${code}` : "";
  const payable = apps.map((a) => ({ a, b: billing(a, a.course, a.group?.startDate, a.payments, st.payments) })).filter((x) => x.b.next);
  const now = Date.now();
  const openWd = ov.moves.find((m) => m.kind === "WITHDRAW" && (m.status === "PENDING" || (m.status === "CODE" && m.codeExpiresAt && m.codeExpiresAt.getTime() > now)));
  const vars = { percent: cfg.percent, days: cfg.holdDays, lessons: cfg.minLessons, min: money(cfg.minWithdraw, locale), every: cfg.withdrawEveryDays };
  const history = [
    // the monthly parts of one full-course payment are shown as one line
    ...[...ov.bonuses.reduce((m, b) => m.set(b.paymentId, [...(m.get(b.paymentId) ?? []), b]), new Map<string, typeof ov.bonuses>()).values()].map((g) => {
      const list = [...g].sort((x, y) => x.part - y.part);
      const live = list.filter((b) => b.status !== "CANCELLED" && b.status !== "REVERSED");
      const next = list.find((b) => b.status === "PENDING");
      const status = live.length === 0 ? list[0].status : live.every((b) => b.status === "AVAILABLE") ? "AVAILABLE" : live.some((b) => b.status === "HELD") ? "HELD" : "PENDING";
      const b = { ...list[0], amount: (live.length ? live : list).reduce((n, x) => n + x.amount, 0), status, unlockAt: next?.unlockAt ?? list[0].unlockAt, availableParts: list.filter((x) => x.status === "AVAILABLE").length };
      return { at: list[0].createdAt, key: list[0].id, kind: "bonus" as const, b };
    }),
    ...ov.moves.filter((m) => !(m.status === "REJECTED" && m.note === "code expired")).map((m) => ({ at: m.createdAt, key: m.id, kind: "move" as const, m })),
  ].sort((x, y) => +y.at - +x.at).slice(0, 120);

  return (
    <div className="container-x max-w-[1000px] py-10">
      <Link href={`/${locale}/account`} className="text-[14px] font-semibold no-underline">← {t.nav.account}</Link>
      <h1 className="mt-3 mb-1 font-serif text-[clamp(26px,6vw,38px)] font-bold text-navy-900">{r.title}</h1>
      <p className="mt-0 mb-6 max-w-[720px] text-muted">{fmt(r.subtitle, vars)}</p>

      {!cfg.enabled && <div role="status" className="card mb-6 p-5 text-[15px] font-semibold text-[#7a5a12]">{r.offTitle}</div>}

      {/* code and link */}
      <section className="card mb-6 border-navy-900 bg-navy-900 p-6 text-white sm:p-8">
        {code ? (
          <ShareInvite code={code} link={link} text={fmt(r.shareText, { code, link })} labels={{ code: r.yourCode, link: r.yourLink, copy: r.copy, copied: r.copied, share: r.share }} />
        ) : (
          <div className="flex items-start gap-3">
            <Icon name="lock" className="mt-1 flex-none text-gold-300" />
            <div><b className="block text-[17px]">{r.notEligibleTitle}</b><p className="mt-1 mb-0 text-[14.5px] text-[#c9d3e1]">{r.notEligibleBody}</p></div>
          </div>
        )}
      </section>

      {/* balance */}
      <section className="mb-6 grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr))]" aria-label={r.balanceAvailable}>
        <div className="card p-5"><p className="m-0 text-[13px] font-semibold text-muted">{r.balanceAvailable}</p><p className={`m-0 mt-1 font-serif text-[30px] font-bold ${bal.available < 0 ? "text-[#8a2f1d]" : "text-[#1f5f33]"}`}>{money(bal.available, locale)}</p>{bal.reserved > 0 && <p className="m-0 mt-1 text-[12.5px] text-muted">{fmt(r.balanceReserved, { amount: money(bal.reserved, locale) })}</p>}</div>
        <div className="card p-5"><p className="m-0 text-[13px] font-semibold text-muted">{r.balancePending}</p><p className="m-0 mt-1 font-serif text-[30px] font-bold text-[#7a5a12]">{money(bal.pending, locale)}</p>{bal.held > 0 && <p className="m-0 mt-1 text-[12.5px] text-muted">{r.balanceHeld}: {money(bal.held, locale)}</p>}</div>
        <div className="card p-5"><p className="m-0 text-[13px] font-semibold text-muted">{r.balanceUsed}</p><p className="m-0 mt-1 font-serif text-[30px] font-bold text-navy-900">{money(bal.applied + bal.withdrawn, locale)}</p></div>
      </section>
      {bal.available < 0 && <p role="status" className="card mb-6 border-[#f0cfc6] bg-[#fbefeb] p-4 text-[14px] text-[#7a2a1a]">{r.balanceNegative}</p>}

      {/* someone invited me */}
      {inviter[0] ? (
        <p className="mb-6 text-[14px] text-muted">{fmt(r.invitedBy, { name: maskName(inviter[0].name) })}</p>
      ) : !myPaid.length && cfg.enabled && (
        <section className="card mb-6 p-5 sm:p-7">
          <h2 className="m-0 mb-1 text-[18px] font-semibold text-navy-900">{r.haveCodeTitle}</h2>
          <p className="mt-0 mb-4 text-[14px] text-muted">{r.haveCodeHint}</p>
          <ActionForm action={attachCodeAction} className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="locale" value={locale} />
            <label className="label flex-[1_1_220px]">{r.yourCode}<input name="code" required minLength={6} maxLength={20} autoCapitalize="characters" autoComplete="off" placeholder="ALTA-XXXXXX" className="input font-mono uppercase" /></label>
            <SubmitButton className="btn-navy min-h-11" pendingText="…">{r.attachBtn}</SubmitButton>
          </ActionForm>
        </section>
      )}

      <div className="grid gap-6 [grid-template-columns:repeat(auto-fit,minmax(min(380px,100%),1fr))]">
        {/* use for tuition */}
        <section className="card p-5 sm:p-7">
          <h2 className="m-0 mb-1 flex items-center gap-2 text-[18px] font-semibold text-navy-900"><Icon name="book" size={19} />{r.applyTitle}</h2>
          <p className="mt-0 mb-4 text-[14px] text-muted">{r.applyHint}</p>
          {payable.length && bal.available > 0 && cfg.enabled ? (
            <ActionForm action={applyBonusAction} resetOnSuccess className="flex flex-col gap-3.5">
              <input type="hidden" name="locale" value={locale} />
              <label className="label">{r.applyCourse}
                <select name="applicationId" className="input">{payable.map(({ a, b }) => <option key={a.id} value={a.id}>{a.course.code} · {tr(a.course.title, locale)} — {fmt(r.applyNext, { amount: money(b.next!.amount, locale) })}</option>)}</select>
              </label>
              <label className="label">{r.applyAmount}<input name="amount" type="number" inputMode="numeric" min={1} step={1} max={Math.min(bal.available, Math.max(...payable.map((x) => x.b.next!.amount)))} defaultValue={Math.min(bal.available, payable[0].b.next!.amount)} required className="input" /></label>
              <SubmitButton className="btn-navy self-start" pendingText="…">{r.applyBtn}</SubmitButton>
            </ActionForm>
          ) : <p className="m-0 rounded-xl bg-ivory p-4 text-[14px] text-muted">{!cfg.enabled ? r.offTitle : payable.length ? r.err.balance : r.applyNone}</p>}
        </section>

        {/* withdraw */}
        <section className="card p-5 sm:p-7">
          <h2 className="m-0 mb-1 flex items-center gap-2 text-[18px] font-semibold text-navy-900"><Icon name="wallet" size={19} />{r.withdrawTitle}</h2>
          <p className="mt-0 mb-4 text-[14px] text-muted">{fmt(r.withdrawHint, vars)}</p>
          {openWd?.status === "CODE" ? (
            <div className="flex flex-col gap-3">
              <ActionForm action={withdrawConfirmAction} className="flex flex-col gap-3.5 rounded-xl border border-gold-500/60 bg-[#fdf7e9] p-4">
                <input type="hidden" name="locale" value={locale} /><input type="hidden" name="id" value={openWd.id} />
                <b className="text-[15px] text-navy-900">{r.withdrawCodeTitle}</b>
                <p className="m-0 text-[13.5px] text-muted">{fmt(r.withdrawCodeHint, { amount: money(-openWd.amount, locale), last4: openWd.cardLast4 ?? "" })}</p>
                <label className="label">{r.withdrawCode}<input name="code" required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" className="input font-mono text-[20px] tracking-[0.3em]" /></label>
                <SubmitButton className="btn-navy self-start" pendingText="…">{r.withdrawConfirmBtn}</SubmitButton>
              </ActionForm>
              <form action={withdrawCancelAction}><input type="hidden" name="locale" value={locale} /><input type="hidden" name="id" value={openWd.id} /><button className="text-[13.5px] font-semibold text-[#8a2f1d]">{r.withdrawCancel}</button></form>
            </div>
          ) : openWd?.status === "PENDING" ? (
            <div className="flex flex-col gap-2 rounded-xl bg-[#fbf7ec] p-4">
              <p className="m-0 text-[14.5px] text-[#4a3d1c]">{fmt(r.withdrawPending, { amount: money(-openWd.amount, locale), last4: openWd.cardLast4 ?? "" })}</p>
              <form action={withdrawCancelAction}><input type="hidden" name="locale" value={locale} /><input type="hidden" name="id" value={openWd.id} /><button className="text-[13.5px] font-semibold text-[#8a2f1d]">{r.withdrawCancel}</button></form>
            </div>
          ) : !cfg.withdrawEnabled || !cfg.enabled ? (
            <p className="m-0 rounded-xl bg-ivory p-4 text-[14px] text-muted">{r.withdrawOff}</p>
          ) : bal.available < cfg.minWithdraw ? (
            <>
              <p className="m-0 rounded-xl bg-ivory p-4 text-[14px] text-muted">{fmt(r.withdrawMin, { min: money(cfg.minWithdraw, locale), left: money(cfg.minWithdraw - Math.max(0, bal.available), locale) })}</p>
              <div className="mt-3 h-2 rounded-full bg-[#eee7d8]" role="progressbar" aria-valuemin={0} aria-valuemax={cfg.minWithdraw} aria-valuenow={Math.max(0, bal.available)}><div className="h-2 rounded-full bg-gold-500" style={{ width: `${Math.min(100, Math.round((Math.max(0, bal.available) / cfg.minWithdraw) * 100))}%` }} /></div>
            </>
          ) : (
            <ActionForm action={withdrawRequestAction} className="flex flex-col gap-3.5">
              <input type="hidden" name="locale" value={locale} />
              <label className="label">{r.withdrawAmount}<input name="amount" type="number" inputMode="numeric" min={cfg.minWithdraw} max={bal.available} step={1} defaultValue={bal.available} required className="input" /></label>
              <label className="label">{r.withdrawHolder}<input name="holder" required minLength={3} maxLength={80} autoComplete="cc-name" defaultValue={user.name} className="input" /><span className="font-normal text-muted">{r.withdrawHolderHint}</span></label>
              <label className="label">{r.withdrawCard}<input name="card" required inputMode="numeric" autoComplete="cc-number" pattern="[0-9 ]{13,23}" maxLength={23} placeholder="0000 0000 0000 0000" className="input font-mono tracking-[0.08em]" /></label>
              <SubmitButton className="btn-navy self-start" pendingText="…">{r.withdrawBtn}</SubmitButton>
            </ActionForm>
          )}
          <p className="mt-4 mb-0 text-[12.5px] text-muted">{r.taxNote}</p>
        </section>
      </div>

      {/* how it works */}
      <section className="card mt-6 p-5 sm:p-7">
        <h2 className="m-0 mb-4 text-[18px] font-semibold text-navy-900">{r.howTitle}</h2>
        <ol className="m-0 grid list-none gap-3 p-0 [grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr))]">
          {r.how.map((x, i) => (
            <li key={i} className="flex gap-3 rounded-xl bg-ivory p-4 text-[14px] leading-snug"><span className="flex size-8 flex-none items-center justify-center rounded-full bg-gold-500 font-bold text-navy-950">{i + 1}</span><span>{fmt(x, vars)}</span></li>
          ))}
        </ol>
        <Link href={`/${locale}/referral#rules`} className="mt-4 inline-block text-[14px] font-semibold">{r.rulesLink} →</Link>
      </section>

      {/* people */}
      <section className="card mt-6 p-5 sm:p-7">
        <h2 className="m-0 mb-3 text-[18px] font-semibold text-navy-900">{r.peopleTitle} {ov.people.length > 0 && <span className="text-muted">({ov.people.length})</span>}</h2>
        {ov.people.length === 0 ? <p className="m-0 text-[14px] text-muted">{r.peopleEmpty}</p> : (
          <ul className="m-0 flex list-none flex-col p-0">
            {ov.people.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-[#eee7d8] py-3 first:border-t-0 first:pt-0">
                <span className="min-w-0"><b className="text-[15px] text-navy-900">{p.name}</b><span className="ml-2 text-[13px] text-muted">{dateShort(p.at)}</span></span>
                <span className="flex items-center gap-2">{p.earned > 0 && <span className="text-[13.5px] font-semibold text-navy-800">{fmt(r.earnedFrom, { amount: money(p.earned, locale) })}</span>}<span className={`chip font-semibold ${stageTone[p.stage]}`}>{(r.stage as Record<string, string>)[p.stage]}</span></span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* history */}
      <section className="card mt-6 p-5 sm:p-7">
        <h2 className="m-0 mb-3 text-[18px] font-semibold text-navy-900">{r.historyTitle}</h2>
        {history.length === 0 ? <p className="m-0 text-[14px] text-muted">{r.historyEmpty}</p> : (
          <ul className="m-0 flex list-none flex-col p-0">
            {history.map((h) => h.kind === "bonus" ? (
              <li key={h.key} className="flex flex-wrap items-start justify-between gap-2 border-t border-[#eee7d8] py-3 first:border-t-0 first:pt-0">
                <span className="min-w-0 flex-[1_1_260px]">
                  <b className="text-[14.5px] text-navy-900">{fmt(r.bonusFrom, { name: ov.names.get(h.b.referredId) ?? "—" })}</b>
                  {h.b.parts > 1 && <span className="ml-1.5 text-[13px] text-muted">· {fmt(r.part, { i: h.b.availableParts, n: h.b.parts })}</span>}
                  <span className="block text-[12.5px] text-muted">{dateShort(h.at)} · {h.b.percent}%
                    {h.b.status === "PENDING" && <> · {fmt(r.unlockOn, { date: date(h.b.unlockAt, locale) })}{h.b.minLessons > 0 ? `, ${fmt(r.needLessons, { n: h.b.minLessons })}` : ""}</>}
                    {(h.b.status === "CANCELLED" || h.b.status === "REVERSED") && h.b.reason === "refund" && <> · {r.reasonRefund}</>}
                  </span>
                </span>
                <span className="flex items-center gap-2"><b className={`whitespace-nowrap text-[15px] ${h.b.status === "CANCELLED" || h.b.status === "REVERSED" ? "text-muted line-through" : "text-[#1f5f33]"}`}>+{money(h.b.amount, locale)}</b><span className={`chip font-semibold ${bonusTone[h.b.status]}`}>{(r.bonusStatus as Record<string, string>)[h.b.status]}</span></span>
              </li>
            ) : (
              <li key={h.key} className="flex flex-wrap items-start justify-between gap-2 border-t border-[#eee7d8] py-3 first:border-t-0 first:pt-0">
                <span className="min-w-0 flex-[1_1_260px]">
                  <b className="text-[14.5px] text-navy-900">{(r.moveKind as Record<string, string>)[h.m.kind] ?? h.m.kind}{h.m.cardLast4 ? ` · ••${h.m.cardLast4}` : ""}</b>
                  <span className="block text-[12.5px] text-muted">{dateShort(h.at)}{h.m.kind === "ADJUST" && h.m.note ? ` · ${h.m.note}` : ""}{h.m.adminNote ? ` · ${h.m.adminNote}` : ""}</span>
                </span>
                <span className="flex items-center gap-2"><b className={`whitespace-nowrap text-[15px] ${h.m.status === "REJECTED" ? "text-muted line-through" : h.m.amount < 0 ? "text-navy-900" : "text-[#1f5f33]"}`}>{h.m.amount > 0 ? "+" : "−"}{money(Math.abs(h.m.amount), locale)}</b><span className={`chip font-semibold ${moveTone[h.m.status] ?? ""}`}>{(r.moveStatus as Record<string, string>)[h.m.status] ?? h.m.status}</span></span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
