import Link from "next/link";
import { revalidatePath } from "next/cache";
import { desc, eq, sql } from "drizzle-orm";
import { db, s } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { date, money } from "@/lib/format";
import { PLANS, activeUntil, botState, isPlan, monthKey } from "@/lib/agent/plans";
import { aiConfigured, extendBot } from "@/lib/agent/core";
import { agentTexts } from "@/lib/agent/texts";
import { ValueButton } from "@/components/ValueButton";

export const dynamic = "force-dynamic";

async function adminAgentAction(fd: FormData) {
  "use server";
  const me = await requireAdmin();
  const id = String(fd.get("id") ?? "");
  const op = String(fd.get("op") ?? "");
  const [b] = await db.select().from(s.agentBots).where(eq(s.agentBots.id, id)).limit(1);
  if (!b) return;
  if (op === "internal") await db.update(s.agentBots).set({ internal: !b.internal }).where(eq(s.agentBots.id, id));
  if (op === "pause") await db.update(s.agentBots).set({ paused: !b.paused }).where(eq(s.agentBots.id, id));
  if (op === "month") {
    // paid in cash / by transfer: recorded as a payment, so it appears in the income report
    const plan = isPlan(b.plan) ? b.plan : "business";
    const [p] = await db.insert(s.payments).values({
      userId: b.ownerId, agentBotId: b.id, amount: PLANS[plan].price, method: "CASH", status: "PAID", paidAt: new Date(),
      description: `ALTA Agent · ${plan} · 1 ամիս · ${b.businessName}`, providerRef: `manual:${me.id}`,
    }).returning({ id: s.payments.id });
    if (p) await extendBot(b.id);
  }
  revalidatePath("/admin/agent");
}

const stateHy = agentTexts("hy").dash.state;

/** All ALTA Agent assistants: who uses it, until when, how much; ALTA's own ones are free. */
export default async function AdminAgent() {
  await requireAdmin();
  const bots = await db.select({ b: s.agentBots, email: s.users.email, owner: s.users.name }).from(s.agentBots)
    .innerJoin(s.users, eq(s.users.id, s.agentBots.ownerId)).orderBy(desc(s.agentBots.createdAt));
  const [{ convs } = { convs: 0 }] = await db.select({ convs: sql<number>`count(*)::int` }).from(s.agentConversations);
  const paying = bots.filter(({ b }) => botState(b) === "active");
  const mrr = paying.reduce((n, { b }) => n + PLANS[isPlan(b.plan) ? b.plan : "start"].price, 0);
  const m = monthKey();
  return (
    <div className="p-5 sm:p-8">
      <h1 className="m-0 font-serif text-[28px] font-bold text-navy-900">ALTA Agent · բաժանորդներ</h1>
      <p className="mt-1 text-[14px] text-muted">Հանրային էջ՝ <Link href="/hy/services/alta-agent" target="_blank">/services/alta-agent</Link> · ALTA-ի սեփական օգնականը ստեղծեք <Link href="/hy/account/agent">ձեր անձնական էջից</Link>. ադմինի օգնականները ինքնաբերաբար անվճար են։</p>
      {!aiConfigured() && <p className="card border-gold-500 bg-[#fdf7e9] p-4 text-[14px]">⚠ AI-ն դեռ միացված չէ։ Vercel → Environment Variables-ում ավելացրեք <code>GEMINI_API_KEY</code> (անվճար՝ aistudio.google.com/apikey)։ Մինչ այդ օգնականը պատասխանում է ստանդարտ նախադասությամբ և խնդրում կոնտակտ։</p>}
      <div className="mt-4 grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(170px,1fr))]">
        {[["Օգնականներ", bots.length], ["Վճարող", paying.length], ["Ամսական եկամուտ", money(mrr)], ["Զրույցներ", convs]].map(([k, v]) => (
          <div key={String(k)} className="card p-4"><p className="m-0 text-[13px] text-muted">{k}</p><p className="m-0 font-serif text-[24px] font-bold text-navy-900">{v}</p></div>
        ))}
      </div>
      <div className="card mt-5 overflow-x-auto">
        <table className="w-full min-w-[860px] border-collapse text-[14px]">
          <thead><tr className="border-b border-line text-left text-[13px] text-muted">
            <th className="p-3">Բիզնես</th><th className="p-3">Սեփականատեր</th><th className="p-3">Փաթեթ</th><th className="p-3">Կարգավիճակ</th><th className="p-3">Մինչև</th><th className="p-3">Այս ամիս</th><th className="p-3">Գործողություններ</th>
          </tr></thead>
          <tbody>
            {bots.map(({ b, email, owner }) => {
              const st = botState(b), until = activeUntil(b);
              return (
                <tr key={b.id} className="border-b border-line align-top">
                  <td className="p-3"><Link href={`/hy/account/agent/${b.id}`} className="font-semibold">{b.businessName}</Link><br /><span className="text-muted">{b.name}</span></td>
                  <td className="p-3">{owner}<br /><span className="text-muted">{email}</span></td>
                  <td className="p-3">{b.internal ? "ALTA (անվճար)" : b.plan}</td>
                  <td className="p-3">{stateHy[st]}</td>
                  <td className="p-3">{until ? date(until) : "∞"}</td>
                  <td className="p-3">{b.usageMonth === m ? b.usageCount : 0}</td>
                  <td className="p-3">
                    <form action={adminAgentAction} className="flex flex-wrap gap-2">
                      <input type="hidden" name="id" value={b.id} />
                      {!b.internal && <ValueButton name="op" value="month" className="btn-gold min-h-9 px-3 text-[13px]">+1 ամիս (կանխիկ/փոխանցում)</ValueButton>}
                      <ValueButton name="op" value="internal" className="btn-soft min-h-9 px-3 text-[13px]">{b.internal ? "Հանել անվճարից" : "Դարձնել անվճար (ALTA)"}</ValueButton>
                      <ValueButton name="op" value="pause" className="btn-soft min-h-9 px-3 text-[13px]">{b.paused ? "Վերագործարկել" : "Դադարեցնել"}</ValueButton>
                    </form>
                  </td>
                </tr>
              );
            })}
            {!bots.length && <tr><td colSpan={7} className="p-6 text-center text-muted">Դեռ օգնականներ չկան։</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
