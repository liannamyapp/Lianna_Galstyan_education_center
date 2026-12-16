import { desc, inArray } from "drizzle-orm";
import { db, s } from "@/db";
import { ValueButton } from "@/components/ValueButton";
import { money, dateShort } from "@/lib/format";
import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/SubmitButton";
import { AdminCard, PageHead, badge, th, td } from "@/components/admin/fields";
import { LiveRefresh } from "@/components/LiveRefresh";

const payStatusHy: Record<string, string> = { PENDING: "Սպասում է հաստատման", PAID: "Հաստատված", FAILED: "Մերժված", REFUNDED: "Վերադարձված" };
import { addManualPayment, setPaymentStatus } from "../actions";

export default async function Payments({ searchParams }: { searchParams: Promise<{ app?: string }> }) {
  const { app: pick } = await searchParams;
  const list = await db.query.payments.findMany({ orderBy: [desc(s.payments.createdAt)], limit: 300, with: { user: true } });
  const apps = await db.query.applications.findMany({ where: inArray(s.applications.status, ["NEW", "INTERVIEW", "APPROVED", "PAID"]), with: { user: true, course: true } });
  const total = list.filter((p) => p.status === "PAID" && p.method !== "BONUS").reduce((n, p) => n + p.amount, 0);
  return (
    <>
      <LiveRefresh poll={list.some((p) => p.status === "PENDING")} every={30000} />
      <PageHead title="Վճարումներ"><span className="chip bg-white font-semibold">Ընդամենը վճարված՝ {money(total)}</span></PageHead>
      <AdminCard title="Ավելացնել կանխիկ / բանկային փոխանցում">
        <ActionForm action={addManualPayment} resetOnSuccess className="grid gap-3 md:grid-cols-[2fr_1fr_2fr_auto] md:items-end">
          <label className="label">Հայտ<select name="applicationId" required defaultValue={pick} className="input">{apps.map((a) => <option key={a.id} value={a.id}>{a.user.name} · {a.course.code}</option>)}</select></label>
          <label className="label">Գումար (֏)<input name="amount" type="number" min={1} required className="input" /></label>
          <label className="label">Նկարագրություն<input name="description" placeholder="Օր.՝ 2-րդ ամիս, կանխիկ" className="input" /></label>
          <label className="flex items-start gap-2 text-[13.5px] md:col-span-4"><input type="checkbox" name="full" className="mt-0.5 size-4 accent-navy-800" /><span>Ամբողջ դասընթացի վճարում՝ զեղչված գնով (դրանից հետո ամսական վճար այլևս չի պահանջվի)։ Եթե առաջին վճարումը հավասար է ամբողջ դասընթացի գնին, սա նշվում է ինքնաշխատ։</span></label>
          <SubmitButton pendingText="…">Ավելացնել</SubmitButton>
        </ActionForm>
      </AdminCard>
      <div className="card mt-6 overflow-x-auto p-2">
        <table className="rtable w-full min-w-[820px] border-collapse">
          <thead><tr><th className={th}>№</th><th className={th}>Ամսաթիվ</th><th className={th}>Ունկնդիր</th><th className={th}>Նկարագրություն</th><th className={th}>Գումար</th><th className={th}>Եղանակ</th><th className={th}>Կարգավիճակ</th><th className={th}></th></tr></thead>
          <tbody>{list.map((p) => (
            <tr key={p.id}>
              <td data-label="№" className={td}>{p.orderNo}</td><td data-label="Ամսաթիվ" className={td}>{dateShort(p.paidAt ?? p.createdAt)}</td>
              <td data-label="Ունկնդիր" className={td}>{p.user.name}<br /><span className="text-muted">{p.user.email}</span></td>
              <td data-label="Նկարագրություն" className={td}>{p.description}{p.method === "CARD" && p.providerData ? <span className="mt-1 block text-[12px] text-muted">Բանկ՝ {bankLine(p.providerData)}</span> : null}</td><td data-label="Գումար" className={`${td} whitespace-nowrap font-semibold`}>{money(p.amount)}</td><td data-label="Եղանակ" className={td}>{p.method === "BONUS" ? "Բոնուս (զեղչ)" : p.method}</td>
              <td data-label="Կարգավիճակ" className={td}><span className={`chip font-semibold ${badge[p.status]}`}>{payStatusHy[p.status]}</span></td>
              <td data-label="" className={td}>
                <form action={setPaymentStatus} className="flex flex-wrap gap-x-3 gap-y-1.5">
                  <input type="hidden" name="id" value={p.id} />
                  {p.status !== "PAID" && p.status !== "REFUNDED" && <ValueButton name="status" value="PAID" className="text-[13px] font-semibold text-[#1f5f33]">Հաստատել</ValueButton>}
                  {p.status === "PENDING" && <ValueButton name="status" value="FAILED" className="text-[13px] font-semibold text-[#8a2f1d]">Մերժել</ValueButton>}
                  {p.status === "PAID" && <ValueButton name="status" value="REFUNDED" className="text-[13px] font-semibold text-[#8a2f1d]">Վերադարձ</ValueButton>}
                </form>
              </td>
            </tr>
          ))}</tbody>
        </table>
        {list.length === 0 && <p className="p-4 text-muted">Վճարումներ դեռ չկան։</p>}
      </div>
    </>
  );
}

/** Short line of what Inecobank answered last (order status, code, reason), for checking card payments. */
function bankLine(d: unknown) {
  const x = (d ?? {}) as Record<string, unknown>;
  return [x.orderNumber !== undefined && `№ ${x.orderNumber}`, x.orderStatus !== undefined && `status ${x.orderStatus}`, x.errorCode !== undefined && `err ${x.errorCode}`, x.actionCode !== undefined && `code ${x.actionCode}`, x.actionCodeDescription || x.errorMessage].filter(Boolean).join(" · ") || "—";
}
