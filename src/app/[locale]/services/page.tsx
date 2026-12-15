import type { Metadata } from "next";
import Link from "next/link";
import type { Locale } from "@/lib/i18n";
import { pageMeta } from "@/lib/seo";
import { agentTexts } from "@/lib/agent/texts";
import { PLANS } from "@/lib/agent/plans";
import { money } from "@/lib/format";
import { Icon } from "@/components/Icon";

export const revalidate = 3600;

export async function generateMetadata({ params }: { params: Promise<{ locale: Locale }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = agentTexts(locale).services;
  return pageMeta({ locale, path: "/services", title: t.title, description: t.lead });
}

/** ALTA Academy's services for businesses: ALTA Agent first, then the team's other services. */
export default async function Services({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const T = agentTexts(locale);
  const t = T.services;
  return (
    <div className="container-x max-w-[1100px] pt-12">
      <p className="eyebrow m-0">{T.nav}</p>
      <h1 className="h-section mt-2 mb-3">{t.title}</h1>
      <p className="m-0 max-w-[680px] text-[16.5px] text-[#3d4757]">{t.lead}</p>

      <Link href={`/${locale}/services/alta-agent`} className="card group mt-8 grid overflow-hidden border-navy-900 bg-navy-900 text-white no-underline md:grid-cols-[1.4fr_1fr]">
        <div className="p-7 sm:p-10">
          <span className="chip bg-gold-500 font-semibold text-navy-950">{t.agentTag}</span>
          <h2 className="mt-4 mb-3 font-serif text-[clamp(26px,4vw,38px)] leading-tight font-bold">{t.agentTitle}</h2>
          <p className="m-0 max-w-[560px] text-[16px] text-[#dbe3ee]">{t.agentText}</p>
          <p className="mt-5 mb-0 flex flex-wrap items-center gap-3">
            <span className="btn-gold min-h-12 group-hover:bg-gold-400">{t.agentCta} →</span>
            <span className="text-[14px] text-gold-300">{t.freeMonth} · {money(PLANS.start.price, locale)}{T.agent.perMonth}+</span>
          </p>
        </div>
        <div aria-hidden="true" className="relative hidden items-center justify-center bg-[radial-gradient(circle_at_50%_45%,rgba(212,168,67,.35),transparent_62%)] md:flex">
          <div className="flex flex-col gap-2.5 p-8">
            <span className="self-start rounded-2xl rounded-bl-md bg-white px-4 py-2.5 text-[14px] text-navy-900 shadow">{locale === "ru" ? "Сколько стоит доставка?" : locale === "en" ? "How much is delivery?" : "Որքա՞ն արժե առաքումը"}</span>
            <span className="self-end rounded-2xl rounded-br-md bg-gold-500 px-4 py-2.5 text-[14px] text-navy-950 shadow">{locale === "ru" ? "По Еревану — 1000 ֏, доставим сегодня 🚀" : locale === "en" ? "1,000 ֏ within Yerevan, delivered today 🚀" : "Երևանում՝ 1000 ֏, կառաքենք այսօր 🚀"}</span>
            <span className="mt-3 flex justify-center gap-4 text-white/80"><Icon name="globe" size={22} /><Icon name="telegram" size={22} /><Icon name="whatsapp" size={22} /></span>
          </div>
        </div>
      </Link>

      <ul className="m-0 mt-6 grid list-none gap-4 p-0 [grid-template-columns:repeat(auto-fit,minmax(min(290px,100%),1fr))]">
        {t.other.map((x) => (
          <li key={x.title} className="card flex flex-col gap-3 p-6">
            <span className="flex size-11 items-center justify-center rounded-xl bg-sand text-navy-800"><Icon name={x.icon} size={20} /></span>
            <h2 className="m-0 text-[18px] font-semibold text-navy-900">{x.title}</h2>
            <p className="m-0 flex-1 text-[14.5px] text-[#3d4757]">{x.text}</p>
            <Link href={`/${locale}/contact`} className="btn-soft mt-1 min-h-11 self-start">{t.ask}</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
