import type { Metadata } from "next";
import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { db, s } from "@/db";
import { requireUser } from "@/lib/auth";
import { fmt, type Locale } from "@/lib/i18n";
import { date, money } from "@/lib/format";
import { agentTexts } from "@/lib/agent/texts";
import { PLANS, PLAN_IDS, activeUntil, botState, isPlan, monthKey } from "@/lib/agent/plans";
import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/SubmitButton";
import { Icon } from "@/components/Icon";
import { createBotAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "ALTA Agent", robots: { index: false } };

const badge: Record<string, string> = {
  internal: "bg-[#fbf2dd] text-[#7a5a12]", trial: "bg-[#e8f0fb] text-[#1d4f91]", active: "bg-[#eef7f0] text-[#1f5f33]",
  expired: "bg-[#fbefeb] text-[#8a2f1d]", paused: "bg-[#efefef] text-[#555]",
};

/** The owner's list of AI assistants + creating a new one (free month). */
export default async function AgentList({ params, searchParams }: { params: Promise<{ locale: Locale }>; searchParams: Promise<{ plan?: string }> }) {
  const { locale } = await params;
  const { plan: pre } = await searchParams;
  const user = await requireUser(locale);
  const T = agentTexts(locale);
  const t = T.dash;
  const bots = await db.select().from(s.agentBots).where(eq(s.agentBots.ownerId, user.id)).orderBy(desc(s.agentBots.createdAt));
  const chosen = isPlan(pre) ? pre : "business";

  return (
    <div className="container-x max-w-[1000px] py-12">
      <Link href={`/${locale}/account`} className="text-[14px] text-muted no-underline hover:text-navy-800">← {locale === "ru" ? "Мой кабинет" : locale === "en" ? "My account" : "Իմ էջը"}</Link>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow m-0">{t.title}</p>
          <h1 className="m-0 mt-1 font-serif text-[clamp(26px,4vw,36px)] font-bold text-navy-900">{t.lead}</h1>
        </div>
        <Link href={`/${locale}/services/alta-agent`} className="text-[14px]">{T.services.agentCta} →</Link>
      </div>

      {bots.length > 0 ? (
        <ul className="m-0 mt-6 grid list-none gap-4 p-0 [grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr))]">
          {bots.map((b) => {
            const st = botState(b);
            const until = activeUntil(b);
            const limit = b.internal ? "∞" : PLANS[isPlan(b.plan) ? b.plan : "start"].replies;
            const used = b.usageMonth === monthKey() ? b.usageCount : 0;
            return (
              <li key={b.id} className="card flex flex-col gap-3 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="m-0 truncate text-[18px] font-semibold text-navy-900">{b.businessName}</p>
                    <p className="m-0 text-[14px] text-muted">{b.name} · {b.internal ? "∞" : T.agent.plans[isPlan(b.plan) ? b.plan : "start"].name}</p>
                  </div>
                  <span className={`chip flex-none font-semibold ${badge[st]}`}>{t.state[st]}</span>
                </div>
                <p className="m-0 text-[13.5px] text-[#3d4757]">{until ? fmt(t.until, { date: date(until, locale) }) : t.forever} · {fmt(t.used, { used, limit })}</p>
                <Link href={`/${locale}/account/agent/${b.id}`} className="btn-navy mt-auto min-h-11 self-start">{t.open}</Link>
              </li>
            );
          })}
        </ul>
      ) : <p className="card mt-6 p-6 text-muted">{t.empty}</p>}

      <section className="card mt-8 p-6 sm:p-8">
        <h2 className="m-0 font-serif text-[24px] font-bold text-navy-900"><Icon name="sparkles" size={20} className="mr-2 inline align-[-2px] text-gold-700" />{t.newTitle}</h2>
        <p className="mt-1 mb-5 text-[14.5px] text-muted">{user.agentTrialAt && user.role !== "ADMIN" ? t.noTrial : t.newLead}</p>
        <ActionForm action={createBotAction} className="flex flex-col gap-4">
          <input type="hidden" name="locale" value={locale} />
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="label">{t.business}<input name="businessName" required minLength={2} maxLength={120} className="input" /></label>
            <label className="label">{t.botName}<input name="name" required minLength={2} maxLength={60} className="input" /></label>
          </div>
          <fieldset className="m-0 border-0 p-0">
            <legend className="mb-2 text-[13.5px] font-semibold text-[#3d4757]">{t.plan}</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              {PLAN_IDS.map((id) => (
                <label key={id} className="card flex cursor-pointer items-start gap-3 p-4 has-[:checked]:border-navy-800 has-[:checked]:ring-2 has-[:checked]:ring-navy-800/20">
                  <input type="radio" name="plan" value={id} defaultChecked={id === chosen} className="mt-1 size-4 accent-[#0f2440]" />
                  <span><b className="block text-navy-900">{T.agent.plans[id].name}</b><span className="text-[13.5px] text-muted">{money(PLANS[id].price, locale)}{T.agent.perMonth}</span></span>
                </label>
              ))}
            </div>
          </fieldset>
          <SubmitButton className="btn-gold min-h-12 self-start">{t.create}</SubmitButton>
        </ActionForm>
      </section>
    </div>
  );
}
