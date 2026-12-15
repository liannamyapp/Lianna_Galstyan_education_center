import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { db, s } from "@/db";
import { requireUser } from "@/lib/auth";
import { fmt, type Locale } from "@/lib/i18n";
import { date, money } from "@/lib/format";
import { siteUrl } from "@/lib/seo";
import { agentTexts } from "@/lib/agent/texts";
import { PLANS, PLAN_IDS, activeUntil, botState, channelAllowed, isPlan, monthKey } from "@/lib/agent/plans";
import { messagesOf } from "@/lib/agent/core";
import { anyOnlinePayment, testPaymentsAllowed } from "@/lib/payments";
import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/SubmitButton";
import { ValueButton } from "@/components/ValueButton";
import { CopyField } from "@/components/agent/CopyField";
import { Icon } from "@/components/Icon";
import {
  changePlanAction, connectTelegramAction, deleteBotAction, disconnectTelegramAction, disconnectWhatsAppAction,
  humanModeAction, importUrlAction, operatorReplyAction, payAction, saveSetupAction, saveWhatsAppAction,
} from "../actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "ALTA Agent", robots: { index: false } };

const TABS = ["setup", "test", "install", "channels", "chats", "billing"] as const;
type Tab = (typeof TABS)[number];

export default async function AgentBot({ params, searchParams }: {
  params: Promise<{ locale: Locale; id: string }>;
  searchParams: Promise<{ tab?: string; c?: string; nopay?: string }>;
}) {
  const { locale, id } = await params;
  const sp = await searchParams;
  const user = await requireUser(locale);
  const [b] = await db.select().from(s.agentBots).where(eq(s.agentBots.id, id)).limit(1);
  if (!b || (b.ownerId !== user.id && user.role !== "ADMIN")) notFound();
  const T = agentTexts(locale);
  const t = T.dash;
  const tab: Tab = (TABS as readonly string[]).includes(sp.tab ?? "") ? sp.tab as Tab : "setup";
  const st = botState(b);
  const until = activeUntil(b);
  const plan = isPlan(b.plan) ? b.plan : "start";
  const used = b.usageMonth === monthKey() ? b.usageCount : 0;
  const site = siteUrl();
  const hidden = <><input type="hidden" name="locale" value={locale} /><input type="hidden" name="botId" value={b.id} /></>;
  const href = (x: Tab, extra = "") => `/${locale}/account/agent/${b.id}?tab=${x}${extra}`;

  return (
    <div className="container-x max-w-[1080px] py-12">
      <Link href={`/${locale}/account/agent`} className="text-[14px] text-muted no-underline hover:text-navy-800">{t.backToList}</Link>
      <header className="card mt-3 flex flex-wrap items-center justify-between gap-4 border-navy-900 bg-navy-900 p-6 text-white">
        <div className="min-w-0">
          <p className="m-0 text-[12.5px] tracking-[0.16em] text-gold-300 uppercase">ALTA Agent · {b.internal ? "ALTA" : T.agent.plans[plan].name}</p>
          <h1 className="m-0 mt-1 truncate font-serif text-[clamp(24px,4vw,34px)] font-bold">{b.businessName}</h1>
          <p className="m-0 mt-1 text-[14px] text-[#c9d3e1]">{b.name} · {t.state[st]} · {until ? fmt(t.until, { date: date(until, locale) }) : t.forever} · {fmt(t.used, { used, limit: b.internal ? "∞" : PLANS[plan].replies })}</p>
        </div>
        {(st === "expired" || st === "paused") && <Link href={href("billing")} className="btn-gold min-h-11">{t.payWith}</Link>}
      </header>

      <nav className="mt-5 flex flex-wrap gap-2" aria-label="ALTA Agent">
        {TABS.map((x) => (
          <Link key={x} href={href(x)} aria-current={tab === x ? "page" : undefined}
            className={`chip min-h-10 font-semibold no-underline ${tab === x ? "bg-navy-800 text-white" : "bg-white text-navy-800 ring-1 ring-line hover:bg-sand"}`}>{t.tabs[x]}</Link>
        ))}
      </nav>

      <div className="mt-5">
        {tab === "setup" && (
          <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
            <ActionForm action={saveSetupAction} className="card flex flex-col gap-4 p-6">
              {hidden}
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="label">{t.business}<input name="businessName" defaultValue={b.businessName} maxLength={120} className="input" /></label>
                <label className="label">{t.botName}<input name="name" defaultValue={b.name} maxLength={60} className="input" /></label>
              </div>
              <label className="label">{t.knowledge}<span className="font-normal text-muted">{t.knowledgeHint}</span>
                <textarea name="knowledge" defaultValue={b.knowledge} rows={14} maxLength={120000} className="input py-3 leading-relaxed" /></label>
              <label className="label">{t.instructions}<span className="font-normal text-muted">{t.instructionsHint}</span>
                <textarea name="instructions" defaultValue={b.instructions} rows={4} maxLength={4000} className="input py-3" /></label>
              <label className="label">{t.welcome}<input name="welcome" defaultValue={b.welcome} maxLength={400} className="input" /></label>
              <div className="grid gap-4 sm:grid-cols-[1fr_140px]">
                <label className="label">{t.leadEmail}<input name="leadEmail" type="email" defaultValue={b.leadEmail ?? ""} className="input" /></label>
                <label className="label">{t.color}<input name="color" type="color" defaultValue={b.color} className="input h-12 cursor-pointer p-1" /></label>
              </div>
              <label className="label">{t.domains}<textarea name="domains" defaultValue={b.domains} rows={2} placeholder="example.am" className="input py-3" /></label>
              <SubmitButton className="btn-navy min-h-12 self-start">{t.save}</SubmitButton>
            </ActionForm>
            <aside className="flex flex-col gap-5">
              <ActionForm action={importUrlAction} className="card flex flex-col gap-3 p-5">
                {hidden}
                <h2 className="m-0 text-[17px] font-semibold text-navy-900"><Icon name="globe" size={17} className="mr-2 inline align-[-3px]" />{t.importTitle}</h2>
                <p className="m-0 text-[13.5px] text-muted">{t.importHint}</p>
                <input name="url" type="url" required placeholder="https://" className="input" />
                <SubmitButton className="btn-soft min-h-11 self-start">{t.importBtn}</SubmitButton>
              </ActionForm>
              <Link href={href("test")} className="card flex items-center gap-3 p-5 no-underline hover:border-navy-800"><Icon name="chat" size={20} className="text-gold-700" /><span className="font-semibold text-navy-900">{t.tabs.test} →</span></Link>
            </aside>
          </div>
        )}

        {tab === "test" && (
          <div className="grid gap-5 lg:grid-cols-[1fr_380px]">
            <div className="card p-6">
              <p className="m-0 text-[15px] text-[#3d4757]">{t.testLead}</p>
              <p className="mt-3 text-[13.5px] text-muted">{t.knowledgeHint}</p>
              <Link href={href("setup")} className="btn-soft mt-2 min-h-11">{t.tabs.setup}</Link>
            </div>
            <iframe title="ALTA Agent" src={`/api/agent/embed/${b.publicKey}?lang=${locale}`} className="h-[600px] w-full rounded-[18px] border border-line bg-white shadow-lg" />
          </div>
        )}

        {tab === "install" && (
          <div className="card flex flex-col gap-4 p-6">
            <p className="m-0 text-[15px] text-[#3d4757]">{t.installLead}</p>
            <CopyField multiline label="HTML" value={`<script src="${site}/api/agent/widget.js" data-key="${b.publicKey}" data-color="${b.color}" async></script>`} />
            <p className="m-0 text-[13.5px] text-muted">{t.installTips}</p>
          </div>
        )}

        {tab === "channels" && (
          <div className="grid gap-5 lg:grid-cols-2">
            <section className="card flex flex-col gap-3 p-6">
              <h2 className="m-0 text-[19px] font-semibold text-navy-900"><Icon name="telegram" size={19} className="mr-2 inline align-[-3px]" />{t.tgTitle}</h2>
              {!channelAllowed(b, "telegram") ? <p className="m-0 text-muted">{t.notInPlan}</p> : b.telegramTokenEnc ? (
                <form action={disconnectTelegramAction} className="flex flex-wrap items-center gap-3">
                  {hidden}<span className="chip bg-[#eef7f0] font-semibold text-[#1f5f33]">{t.connected} · @{b.telegramUsername}</span>
                  <SubmitButton className="btn-soft min-h-10">{t.disconnect}</SubmitButton>
                </form>
              ) : (
                <ActionForm action={connectTelegramAction} className="flex flex-col gap-3">
                  {hidden}<p className="m-0 text-[14px] text-muted">{t.tgLead}</p>
                  <label className="label">{t.tgToken}<input name="token" required autoComplete="off" placeholder="123456789:AA…" className="input font-mono" /></label>
                  <SubmitButton className="btn-navy min-h-11 self-start">{t.connect}</SubmitButton>
                </ActionForm>
              )}
            </section>
            <section className="card flex flex-col gap-3 p-6">
              <h2 className="m-0 text-[19px] font-semibold text-navy-900"><Icon name="whatsapp" size={19} className="mr-2 inline align-[-3px]" />{t.waTitle}</h2>
              {!channelAllowed(b, "whatsapp") ? <p className="m-0 text-muted">{t.notInPlan}</p> : (
                <>
                  <p className="m-0 text-[14px] text-muted">{t.waLead}</p>
                  {b.waTokenEnc ? (
                    <form action={disconnectWhatsAppAction} className="flex flex-wrap items-center gap-3">
                      {hidden}<span className="chip bg-[#eef7f0] font-semibold text-[#1f5f33]">{t.connected} · {b.waPhoneId}</span>
                      <SubmitButton className="btn-soft min-h-10">{t.disconnect}</SubmitButton>
                    </form>
                  ) : (
                    <ActionForm action={saveWhatsAppAction} className="flex flex-col gap-3">
                      {hidden}
                      <label className="label">{t.waPhone}<input name="phoneId" required inputMode="numeric" className="input font-mono" /></label>
                      <label className="label">{t.waToken}<input name="token" required autoComplete="off" className="input font-mono" /></label>
                      <SubmitButton className="btn-navy min-h-11 self-start">{t.connect}</SubmitButton>
                    </ActionForm>
                  )}
                  {b.waVerifyToken && <>
                    <CopyField label={t.webhookUrl} value={`${site}/api/agent/whatsapp/${b.id}`} />
                    <CopyField label={t.verifyToken} value={b.waVerifyToken} />
                  </>}
                </>
              )}
            </section>
          </div>
        )}

        {tab === "chats" && <Chats botId={b.id} locale={locale} open={sp.c} hidden={hidden} href={href} />}

        {tab === "billing" && (
          <div className="grid gap-5 lg:grid-cols-2">
            <section className="card flex flex-col gap-4 p-6">
              <h2 className="m-0 text-[19px] font-semibold text-navy-900">{t.tabs.billing}</h2>
              {b.internal ? <p className="m-0 text-[15px]">{t.state.internal}</p> : <>
                <p className="m-0 text-[15px]">{t.state[st]} · {until ? fmt(t.until, { date: date(until, locale) }) : ""}</p>
                <p className="m-0 font-serif text-[30px] font-bold text-navy-900">{money(PLANS[plan].price, locale)}<span className="text-[15px] font-normal text-muted">{T.agent.perMonth}</span></p>
                <p className="m-0 text-[14px] text-muted">{t.billingLead}</p>
                {(await anyOnlinePayment()) || testPaymentsAllowed(user.role) ? (
                  <form action={payAction} className="flex flex-wrap gap-3">
                    {hidden}
                    <ValueButton name="method" value="card" className="btn-gold min-h-12"><Icon name="card" size={18} />{t.payWith} · {t.card}</ValueButton>
                    <ValueButton name="method" value="idram" className="btn-navy min-h-12">{t.idram}</ValueButton>
                  </form>
                ) : null}
                <p className={`m-0 rounded-xl p-4 text-[14px] ${sp.nopay ? "border border-gold-500/60 bg-[#fdf7e9]" : "bg-sand"}`}>{t.transfer} <Link href={`/${locale}/contact`}>→</Link></p>
              </>}
            </section>
            {!b.internal && (
              <section className="card flex flex-col gap-3 p-6">
                <h2 className="m-0 text-[19px] font-semibold text-navy-900">{t.changePlan}</h2>
                <form action={changePlanAction} className="flex flex-col gap-2">
                  {hidden}
                  {PLAN_IDS.map((id) => (
                    <ValueButton key={id} name="plan" value={id} disabled={id === plan}
                      className={`flex min-h-12 items-center justify-between rounded-xl px-4 text-left ring-1 ring-line ${id === plan ? "bg-navy-800 text-white" : "bg-white text-navy-900 hover:bg-sand"}`}>
                      <span className="font-semibold">{T.agent.plans[id].name}</span><span>{money(PLANS[id].price, locale)}{T.agent.perMonth}</span>
                    </ValueButton>
                  ))}
                </form>
              </section>
            )}
            <form action={deleteBotAction} className="lg:col-span-2">
              {hidden}
              <details className="text-[14px] text-muted"><summary className="cursor-pointer">{t.deleteBot}</summary>
                <p>{t.deleteConfirm}</p><SubmitButton className="btn-soft min-h-10 text-[#8a2f1d]">{t.deleteBot}</SubmitButton>
              </details>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}

async function Chats({ botId, locale, open, hidden, href }: { botId: string; locale: Locale; open?: string; hidden: React.ReactNode; href: (x: Tab, extra?: string) => string }) {
  const t = agentTexts(locale).dash;
  const convs = await db.select().from(s.agentConversations).where(eq(s.agentConversations.botId, botId)).orderBy(desc(s.agentConversations.lastMessageAt)).limit(100);
  if (!convs.length) return <p className="card p-6 text-muted">{t.chatsEmpty}</p>;
  const cur = convs.find((c) => c.id === open) ?? convs[0];
  const msgs = await messagesOf(cur.id);
  if (cur.unread) await db.update(s.agentConversations).set({ unread: 0 }).where(and(eq(s.agentConversations.id, cur.id), eq(s.agentConversations.botId, botId)));
  const chIcon: Record<string, string> = { web: "globe", telegram: "telegram", whatsapp: "whatsapp" };
  return (
    <div className="grid gap-5 lg:grid-cols-[300px_1fr]">
      <ul className="card m-0 flex max-h-[640px] list-none flex-col overflow-y-auto p-2">
        {convs.map((c) => (
          <li key={c.id}>
            <Link href={href("chats", `&c=${c.id}`)} className={`flex items-center gap-3 rounded-xl px-3 py-3 no-underline ${c.id === cur.id ? "bg-sand" : "hover:bg-[#faf8f3]"}`}>
              <Icon name={chIcon[c.channel] ?? "chat"} size={18} className="flex-none text-navy-800" />
              <span className="min-w-0 flex-1"><b className="block truncate text-[14.5px] text-navy-900">{c.name || c.contact || `#${c.externalId.slice(-6)}`}</b>
                <span className="text-[12.5px] text-muted">{date(c.lastMessageAt, locale)}{c.humanMode ? " · 👤" : ""}</span></span>
              {c.unread > 0 && c.id !== cur.id && <span className="chip bg-gold-500 px-2 py-0.5 text-[12px] font-bold text-navy-950">{c.unread}</span>}
            </Link>
          </li>
        ))}
      </ul>
      <section className="card flex min-h-[480px] flex-col p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4">
          <div><b className="text-navy-900">{cur.name || `#${cur.externalId.slice(-6)}`}</b>{cur.contact && <span className="ml-2 text-[14px] text-muted">{cur.contact}</span>}
            <p className="m-0 text-[13px] text-muted">{cur.humanMode ? t.human : t.aiOn}</p></div>
          <form action={humanModeAction}>{hidden}<input type="hidden" name="conversationId" value={cur.id} /><input type="hidden" name="on" value={cur.humanMode ? "0" : "1"} />
            <SubmitButton className="btn-soft min-h-10">{cur.humanMode ? t.giveBack : t.takeOver}</SubmitButton></form>
        </div>
        <div className="flex max-h-[460px] flex-1 flex-col gap-2 overflow-y-auto bg-[#f6f5f2] p-4">
          {msgs.map((m) => (
            <p key={m.id} className={`m-0 max-w-[82%] rounded-2xl px-3.5 py-2.5 text-[14.5px] whitespace-pre-wrap ${m.role === "user" ? "self-start border border-line bg-white" : m.role === "operator" ? "self-end bg-gold-500 text-navy-950" : "self-end bg-navy-800 text-white"}`}>
              {m.body}<span className="mt-1 block text-[11px] opacity-60">{m.role === "assistant" ? "AI · " : m.role === "operator" ? "👤 · " : ""}{m.createdAt.toISOString().slice(11, 16)}</span>
            </p>
          ))}
        </div>
        <ActionForm action={operatorReplyAction} resetOnSuccess className="flex flex-col gap-2 border-t border-line p-4">
          {hidden}<input type="hidden" name="conversationId" value={cur.id} />
          <textarea name="body" required rows={2} maxLength={4000} placeholder={t.reply} className="input py-3" />
          <SubmitButton className="btn-navy min-h-11 self-end">{t.send}</SubmitButton>
        </ActionForm>
      </section>
    </div>
  );
}
