import { desc, eq, inArray, isNotNull, like, sql } from "drizzle-orm";
import { db, s } from "@/db";
import { getSettings } from "@/lib/settings";
import { money, dateShort, date } from "@/lib/format";
import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/SubmitButton";
import { ValueButton } from "@/components/ValueButton";
import { AdminCard, PageHead, Check, th, td } from "@/components/admin/fields";
import { reasonHy, releaseDue } from "@/lib/referral";
import { adjustAction, bonusAction, closeWithdrawalAction, revealCardAction, saveReferralSettings } from "./actions";

export const dynamic = "force-dynamic";

const bonusHy: Record<string, string> = { PENDING: "Սպասման մեջ", HELD: "Ստուգման մեջ", AVAILABLE: "Հասանելի", CANCELLED: "Չեղարկված", REVERSED: "Հետ է վերցվել" };
const bonusTone: Record<string, string> = { PENDING: "bg-[#fbf2dd] text-[#7a5a12]", HELD: "bg-[#fbefeb] text-[#8a2f1d]", AVAILABLE: "bg-[#e3f1e6] text-[#1f5f33]", CANCELLED: "bg-[#eef0f3] text-[#6b7280]", REVERSED: "bg-[#eef0f3] text-[#6b7280]" };
const actionHy: Record<string, string> = {
  "referral.attach": "Պրոմոկոդը կցվեց", "referral.accrue": "Բոնուս հաշվարկվեց", "referral.reverse": "Բոնուսը հետ վերցվեց (վերադարձ)", "referral.apply": "Զեղչ ուսման վարձից",
  "referral.withdraw.request": "Դուրսբերման հայտ", "referral.withdraw.confirm": "Հայտը հաստատվեց կոդով", "referral.withdraw.cancel": "Ունկնդիրը չեղարկեց հայտը",
  "referral.withdraw.paid": "Դուրսբերումը վճարվեց", "referral.withdraw.reject": "Դուրսբերումը մերժվեց", "referral.card.view": "Ադմինը դիտեց քարտի համարը",
  "referral.bonus.release": "Բոնուսը հաստատվեց ձեռքով", "referral.bonus.cancel": "Բոնուսը չեղարկվեց ձեռքով", "referral.bonus.hold": "Բոնուսը սառեցվեց", "referral.adjust": "Ձեռքով ճշգրտում", "referral.settings": "Կարգավորումները փոխվեցին",
};

export default async function Referrals() {
  await releaseDue();
  const cfg = (await getSettings()).referral;
  const [withdrawals, held, recent, totals, top, logs, referrers] = await Promise.all([
    db.query.referralMoves.findMany({ where: eq(s.referralMoves.status, "PENDING"), with: { user: true }, orderBy: [desc(s.referralMoves.createdAt)] }),
    db.query.referralBonuses.findMany({ where: eq(s.referralBonuses.status, "HELD"), with: { referrer: true, referred: true }, orderBy: [desc(s.referralBonuses.createdAt)] }),
    db.query.referralBonuses.findMany({ with: { referrer: true, referred: true }, orderBy: [desc(s.referralBonuses.createdAt)], limit: 60 }),
    db.select({ status: s.referralBonuses.status, n: sql<number>`coalesce(sum(${s.referralBonuses.amount}),0)::int` }).from(s.referralBonuses).groupBy(s.referralBonuses.status),
    db.select({ id: s.users.id, name: s.users.name, email: s.users.email, code: s.users.referralCode, n: sql<number>`(select count(*)::int from users r where r.referred_by_id = "users"."id")` })
      .from(s.users).where(isNotNull(s.users.referralCode)).orderBy(desc(sql`(select count(*) from users r where r.referred_by_id = "users"."id")`)).limit(15),
    db.select().from(s.auditLog).where(like(s.auditLog.action, "referral.%")).orderBy(desc(s.auditLog.createdAt)).limit(40),
    db.select({ id: s.users.id, name: s.users.name, email: s.users.email }).from(s.users).where(isNotNull(s.users.referralCode)).orderBy(s.users.name),
  ]);
  const flagged = await db.select({ id: s.users.id, name: s.users.name, email: s.users.email, flags: s.users.referralFlags, by: s.users.referredById })
    .from(s.users).where(sql`jsonb_array_length(${s.users.referralFlags}) > 0`).orderBy(desc(s.users.referredAt)).limit(30);
  const names = new Map((flagged.length ? await db.select({ id: s.users.id, name: s.users.name }).from(s.users).where(inArray(s.users.id, flagged.map((f) => f.by).filter(Boolean) as string[])) : []).map((u) => [u.id, u.name]));
  const sum = (st: string) => totals.find((x) => x.status === st)?.n ?? 0;
  const paidOut = await db.select({ n: sql<number>`coalesce(-sum(${s.referralMoves.amount}),0)::int` }).from(s.referralMoves).where(sql`${s.referralMoves.kind} in ('WITHDRAW','APPLY') and ${s.referralMoves.status} = 'DONE'`);

  return (
    <>
      <PageHead title="Ռեֆերալ ծրագիր · «Հրավիրիր ընկերոջդ»">
        <a href="/hy/referral" target="_blank" rel="noopener" className="btn-soft min-h-10">Հանրային էջը</a>
      </PageHead>

      <div className="mb-6 grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(190px,100%),1fr))]">
        {[["Սպասման մեջ", sum("PENDING")], ["Հասանելի (ունկնդիրների մոտ)", sum("AVAILABLE")], ["Ստուգման մեջ", sum("HELD")], ["Օգտագործված / վճարված", paidOut[0]?.n ?? 0]].map(([l, n]) => (
          <div key={l} className="card p-5"><p className="m-0 text-[13px] font-semibold text-muted">{l}</p><p className="m-0 mt-1 font-serif text-[26px] font-bold text-navy-900">{money(Number(n))}</p></div>
        ))}
      </div>

      <AdminCard title={`Դուրսբերման հայտեր${withdrawals.length ? ` (${withdrawals.length})` : ""}`}>
        {withdrawals.length === 0 ? <p className="m-0 text-muted">Բաց հայտեր չկան։</p> : (
          <div className="flex flex-col gap-4">
            {withdrawals.map((w) => (
              <div key={w.id} className="rounded-2xl border border-line p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <b className="text-[16px] text-navy-900">{money(-w.amount)} · {w.user.name}</b>
                  <span className="text-[13px] text-muted">{dateShort(w.createdAt)} · {w.user.email} · {w.user.phone ?? ""}</span>
                </div>
                <p className="mt-1 mb-3 text-[14px]">Քարտատեր՝ <b>{w.cardHolder}</b> · քարտ ••{w.cardLast4} {w.cardHolder && w.cardHolder.toLowerCase() !== w.user.name.toLowerCase() && <span className="ml-1 rounded bg-[#fbefeb] px-1.5 text-[12px] font-semibold text-[#8a2f1d]">անունը չի համընկնում հաշվի անվան հետ</span>}</p>
                <ActionForm action={revealCardAction} className="mb-3 flex flex-wrap items-center gap-2">
                  <input type="hidden" name="id" value={w.id} />
                  <SubmitButton className="btn-soft min-h-10 text-[13.5px]" pendingText="…">Ցույց տալ քարտի ամբողջական համարը</SubmitButton>
                  <span className="text-[12px] text-muted">Դիտումը գրանցվում է մատյանում։ Համարը կջնջվի հայտը փակելուց հետո։</span>
                </ActionForm>
                <form action={closeWithdrawalAction} className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="id" value={w.id} />
                  <label className="label flex-[1_1_260px] text-[13px]">Մեկնաբանություն (կտեսնի ունկնդիրը)<input name="note" maxLength={300} placeholder="Օր.՝ փոխանցված է, պահված է եկամտային հարկը" className="input min-h-10" /></label>
                  <ValueButton name="action" value="paid" className="btn-navy min-h-10">✓ Վճարված է</ValueButton>
                  <ValueButton name="action" value="reject" className="btn-soft min-h-10 text-[#8a2f1d]">Մերժել</ValueButton>
                </form>
              </div>
            ))}
          </div>
        )}
      </AdminCard>

      <div className="mt-6"><AdminCard title={`Ստուգման սպասող բոնուսներ${held.length ? ` (${held.length})` : ""}`}>
        {held.length === 0 ? <p className="m-0 text-muted">Կասկածելի բոնուսներ չկան։</p> : (
          <div className="overflow-x-auto"><table className="rtable w-full min-w-[720px] border-collapse">
            <thead><tr><th className={th}>Ամսաթիվ</th><th className={th}>Հրավիրող</th><th className={th}>Հրավիրված</th><th className={th}>Գումար</th><th className={th}>Պատճառ</th><th className={th}></th></tr></thead>
            <tbody>{held.map((b) => (
              <tr key={b.id}>
                <td data-label="Ամսաթիվ" className={td}>{dateShort(b.createdAt)}</td>
                <td data-label="Հրավիրող" className={td}>{b.referrer.name}<br /><span className="text-muted">{b.referrer.email} · {b.referrer.phone ?? ""}</span></td>
                <td data-label="Հրավիրված" className={td}>{b.referred.name}<br /><span className="text-muted">{b.referred.email} · {b.referred.phone ?? ""}</span></td>
                <td data-label="Գումար" className={`${td} font-semibold whitespace-nowrap`}>{money(b.amount)}{b.parts > 1 ? ` (${b.part}/${b.parts})` : ""}</td>
                <td data-label="Պատճառ" className={td}>{reasonHy(b.reason)}</td>
                <td data-label="" className={td}><form action={bonusAction} className="flex flex-wrap gap-3"><input type="hidden" name="id" value={b.id} /><ValueButton name="action" value="release" className="text-[13px] font-semibold text-[#1f5f33]">Հաստատել</ValueButton><ValueButton name="action" value="cancel" className="text-[13px] font-semibold text-[#8a2f1d]">Չեղարկել</ValueButton></form></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </AdminCard></div>

      {flagged.length > 0 && <div className="mt-6"><AdminCard title="Կասկածելի գրանցումներ (նույն սարք / ցանց)">
        <ul className="m-0 flex list-none flex-col gap-2 p-0 text-[14px]">{flagged.map((f) => <li key={f.id}><b>{f.name}</b> ({f.email}) ← {names.get(f.by ?? "") ?? "—"} · <span className="text-[#8a2f1d]">{reasonHy(f.flags.join(","))}</span></li>)}</ul>
        <p className="mt-3 mb-0 text-[12.5px] text-muted">Սա միայն նշան է. նույն ընտանիքը կամ աշխատավայրը կարող է ունենալ նույն ցանցը։ Նման հրավերների բոնուսները ավտոմատ սառեցվում են մինչև ձեր ստուգումը։</p>
      </AdminCard></div>}

      <div className="mt-6"><AdminCard title="Վերջին բոնուսները">
        {recent.length === 0 ? <p className="m-0 text-muted">Բոնուսներ դեռ չկան։ Դրանք կհայտնվեն, երբ հրավիրված ունկնդիրը կատարի առաջին վճարումը։</p> : (
          <div className="overflow-x-auto"><table className="rtable w-full min-w-[720px] border-collapse">
            <thead><tr><th className={th}>Ամսաթիվ</th><th className={th}>Հրավիրող</th><th className={th}>Հրավիրված</th><th className={th}>Գումար</th><th className={th}>Կարգավիճակ</th><th className={th}>Հասանելի կլինի</th></tr></thead>
            <tbody>{recent.map((b) => (
              <tr key={b.id}>
                <td data-label="Ամսաթիվ" className={td}>{dateShort(b.createdAt)}</td>
                <td data-label="Հրավիրող" className={td}>{b.referrer.name}</td>
                <td data-label="Հրավիրված" className={td}>{b.referred.name}</td>
                <td data-label="Գումար" className={`${td} whitespace-nowrap font-semibold`}>{money(b.amount)} <span className="font-normal text-muted">({b.percent}%{b.parts > 1 ? ` · ${b.part}/${b.parts}` : ""})</span></td>
                <td data-label="Կարգավիճակ" className={td}><span className={`chip font-semibold ${bonusTone[b.status]}`}>{bonusHy[b.status]}</span>{b.reason && <span className="block text-[12px] text-muted">{reasonHy(b.reason)}</span>}</td>
                <td data-label="Հասանելի կլինի" className={td}>{b.status === "PENDING" ? <>{date(b.unlockAt)}{b.minLessons ? <span className="block text-[12px] text-muted">+ {b.minLessons} դաս</span> : null}</> : b.availableAt ? dateShort(b.availableAt) : "—"}
                  {b.status === "PENDING" && <form action={bonusAction} className="mt-1 flex gap-3"><input type="hidden" name="id" value={b.id} /><ValueButton name="action" value="hold" className="text-[12px] font-semibold text-[#7a5a12]">Սառեցնել</ValueButton><ValueButton name="action" value="cancel" className="text-[12px] font-semibold text-[#8a2f1d]">Չեղարկել</ValueButton></form>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </AdminCard></div>

      <div className="mt-6 grid gap-6 [grid-template-columns:repeat(auto-fit,minmax(min(420px,100%),1fr))]">
        <AdminCard title="Լավագույն հրավիրողները">
          {top.length === 0 ? <p className="m-0 text-muted">Դեռ չկան։</p> : (
            <ol className="m-0 flex flex-col gap-1.5 pl-5 text-[14px]">{top.map((u) => <li key={u.id}><b>{u.name}</b> <span className="font-mono text-[12.5px] text-muted">{u.code}</span> — {u.n} հրավիրված</li>)}</ol>
          )}
        </AdminCard>
        <AdminCard title="Մնացորդի ձեռքով ճշգրտում">
          <ActionForm action={adjustAction} resetOnSuccess className="flex flex-col gap-3">
            <label className="label">Ունկնդիր<select name="userId" required className="input">{referrers.map((u) => <option key={u.id} value={u.id}>{u.name} · {u.email}</option>)}</select></label>
            <label className="label">Գումար (֏, մինուսով՝ հանելու համար)<input name="amount" type="number" step={1} required className="input" /></label>
            <label className="label">Պատճառ (կտեսնի ունկնդիրը)<input name="note" required minLength={3} maxLength={200} className="input" /></label>
            <SubmitButton className="btn-navy self-start" pendingText="…">Գրանցել</SubmitButton>
          </ActionForm>
        </AdminCard>
      </div>

      <div className="mt-6"><AdminCard title="Կարգավորումներ">
        <ActionForm action={saveReferralSettings} className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-x-6"><Check name="enabled" label="Ծրագիրը միացված է" defaultChecked={cfg.enabled} /><Check name="withdrawEnabled" label="Թույլատրել քարտին դուրսբերում" defaultChecked={cfg.withdrawEnabled} /></div>
          <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr))]">
            <label className="label">Բոնուսի տոկոս (%)<input name="percent" type="number" step="0.1" min={0} max={30} defaultValue={cfg.percent} className="input" /></label>
            <label className="label">Սպասման օրեր<input name="holdDays" type="number" min={0} max={90} defaultValue={cfg.holdDays} className="input" /></label>
            <label className="label">Նվազագույն դասեր (հրավիրվածի)<input name="minLessons" type="number" min={0} max={40} defaultValue={cfg.minLessons} className="input" /></label>
            <label className="label">Նվազագույն դուրսբերում (֏)<input name="minWithdraw" type="number" min={1000} step={500} defaultValue={cfg.minWithdraw} className="input" /></label>
            <label className="label">Դուրսբերում՝ օրը մեկ անգամ<input name="withdrawEveryDays" type="number" min={0} max={365} defaultValue={cfg.withdrawEveryDays} className="input" /></label>
            <label className="label">Նոր հրավիրվածներ 30 օրում (ավելին՝ ստուգման)<input name="monthlyCap" type="number" min={0} max={1000} defaultValue={cfg.monthlyCap} className="input" /></label>
          </div>
          <p className="m-0 text-[12.5px] text-muted">Տոկոսի փոփոխությունը կիրառվում է միայն նոր վճարումների նկատմամբ. արդեն հաշվարկված բոնուսները չեն փոխվում։ Դասերի քանակը հաշվվում է էլ. մատյանից (ներկա, ուշացած, դիտել է ձայնագրությունը)։</p>
          <SubmitButton className="btn-navy self-start" pendingText="…">Պահպանել</SubmitButton>
        </ActionForm>
      </AdminCard></div>

      <div className="mt-6"><AdminCard title="Գործողությունների մատյան">
        {logs.length === 0 ? <p className="m-0 text-muted">Գրառումներ դեռ չկան։</p> : (
          <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[13px]">{logs.map((l) => <li key={l.id} className="border-t border-[#eee7d8] py-1.5 first:border-t-0"><span className="text-muted">{new Intl.DateTimeFormat("ru-RU", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Yerevan" }).format(l.createdAt)}</span> · {actionHy[l.action] ?? l.action}{typeof l.meta.amount === "number" ? ` · ${money(Math.abs(l.meta.amount as number))}` : ""}</li>)}</ul>
        )}
      </AdminCard></div>
    </>
  );
}
