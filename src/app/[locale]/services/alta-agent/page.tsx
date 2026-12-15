import type { Metadata } from "next";
import Link from "next/link";
import type { Locale } from "@/lib/i18n";
import { JsonLd, pageMeta, siteUrl } from "@/lib/seo";
import { agentTexts } from "@/lib/agent/texts";
import { PLANS, PLAN_IDS } from "@/lib/agent/plans";
import { CurrencySwitch, Price } from "@/components/Currency";
import { Icon } from "@/components/Icon";

export const revalidate = 3600;

export async function generateMetadata({ params }: { params: Promise<{ locale: Locale }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = agentTexts(locale).agent;
  return pageMeta({ locale, path: "/services/alta-agent", title: t.title, description: t.lead });
}

/** Public landing page of ALTA Agent: what it does, how to start, plans (first month free), FAQ. */
export default async function AltaAgent({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const T = agentTexts(locale);
  const t = T.agent;
  const start = (plan?: string) => `/${locale}/account/agent${plan ? `?plan=${plan}` : ""}`;
  return (
    <div className="container-x max-w-[1120px] pt-12">
      <JsonLd data={{
        "@context": "https://schema.org", "@type": "Product", name: "ALTA Agent", description: t.lead, brand: { "@type": "Brand", name: "ALTA Academy" },
        offers: PLAN_IDS.map((id) => ({ "@type": "Offer", name: t.plans[id].name, price: PLANS[id].price, priceCurrency: "AMD", url: `${siteUrl()}/${locale}/services/alta-agent#pricing` })),
      }} />
      <Link href={`/${locale}/services`} className="text-[14px] text-muted no-underline hover:text-navy-800">← {T.nav}</Link>
      <section className="card mt-3 overflow-hidden border-navy-900 bg-navy-900 p-7 text-white sm:p-12">
        <p className="m-0 text-[12.5px] tracking-[0.16em] text-gold-300 uppercase">{t.eyebrow} · {T.services.agentTag}</p>
        <h1 className="mt-2 mb-4 max-w-[760px] font-serif text-[clamp(30px,5.4vw,52px)] leading-[1.08] font-bold">{t.title}</h1>
        <p className="m-0 max-w-[700px] text-[17px] text-[#dbe3ee]">{t.lead}</p>
        <div className="mt-7 flex flex-wrap gap-3">
          <Link href={start()} className="btn-gold min-h-12">{t.ctaStart}</Link>
          <a href="#how" className="btn-ghost min-h-12">{t.ctaHow}</a>
        </div>
        <p className="mt-4 mb-0 text-[14px] text-gold-300">{t.trialNote}</p>
      </section>

      <section className="mt-12">
        <h2 className="h-section mb-6">{t.featuresTitle}</h2>
        <ul className="m-0 grid list-none gap-4 p-0 [grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr))]">
          {t.features.map((f) => (
            <li key={f.title} className="card flex gap-4 p-5">
              <span className="flex size-11 flex-none items-center justify-center rounded-xl bg-[#fdf7e9] text-gold-700"><Icon name={f.icon} size={20} /></span>
              <span><b className="block text-[16.5px] text-navy-900">{f.title}</b><span className="text-[14.5px] text-[#3d4757]">{f.text}</span></span>
            </li>
          ))}
        </ul>
      </section>

      <section id="how" className="mt-12 scroll-mt-24">
        <h2 className="h-section mb-6">{t.howTitle}</h2>
        <ol className="m-0 grid list-none gap-4 p-0 [grid-template-columns:repeat(auto-fit,minmax(min(230px,100%),1fr))]">
          {t.how.map((x, i) => (
            <li key={i} className="card flex flex-col gap-3 p-5"><span className="flex size-10 items-center justify-center rounded-full bg-gold-500 text-[17px] font-bold text-navy-950">{i + 1}</span><span className="text-[15px] leading-snug">{x}</span></li>
          ))}
        </ol>
      </section>

      <section id="pricing" className="mt-12 scroll-mt-24">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div><h2 className="h-section m-0">{t.pricingTitle}</h2><p className="mt-2 mb-0 text-[15.5px] text-[#3d4757]">{t.pricingLead}</p></div>
          <CurrencySwitch label={t.currency} note={t.currencyNote} />
        </div>
        <div className="grid gap-5 [grid-template-columns:repeat(auto-fit,minmax(min(290px,100%),1fr))]">
          {PLAN_IDS.map((id) => {
            const p = t.plans[id], hot = id === "business";
            return (
              <div key={id} className={`card relative flex flex-col p-7 ${hot ? "border-2 border-gold-500 shadow-[0_18px_44px_rgba(15,36,64,.12)]" : ""}`}>
                {hot && <span className="chip absolute -top-3.5 left-6 bg-gold-500 font-semibold text-navy-950">{t.popular}</span>}
                <h3 className="m-0 font-serif text-[26px] font-bold text-navy-900">{p.name}</h3>
                <p className="mt-1 mb-4 text-[14px] text-muted">{p.for}</p>
                <p className="m-0 font-serif text-[36px] leading-none font-bold text-navy-900"><Price amd={PLANS[id].price} locale={locale} /><span className="font-sans text-[15px] font-normal text-muted">{t.perMonth}</span></p>
                <p className="mt-2 mb-5 text-[13.5px] font-semibold text-[#1f5f33]">✓ {T.services.freeMonth}</p>
                <ul className="m-0 mb-6 flex flex-1 list-none flex-col gap-2.5 p-0">
                  {p.features.map((f) => <li key={f} className="flex gap-2.5 text-[14.5px]"><Icon name="check" size={18} className="mt-0.5 flex-none text-[#1f5f33]" />{f}</li>)}
                </ul>
                <Link href={start(id)} className={`${hot ? "btn-gold" : "btn-navy"} min-h-12`}>{t.choose} · {T.services.freeMonth}</Link>
              </div>
            );
          })}
        </div>
      </section>

      <section className="mt-12">
        <h2 className="h-section mb-6">{t.faqTitle}</h2>
        <div className="flex flex-col gap-3">
          {t.faq.map(([q, a]) => (
            <details key={q} className="card group p-5">
              <summary className="cursor-pointer list-none text-[16.5px] font-semibold text-navy-900 [&::-webkit-details-marker]:hidden">{q}<span className="float-right transition-transform group-open:rotate-45">+</span></summary>
              <p className="mt-3 mb-0 text-[15px] leading-relaxed text-[#3d4757]">{a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="card mt-12 flex flex-wrap items-center justify-between gap-5 border-gold-500/60 bg-[#fdf7e9] p-7 sm:p-9">
        <div><h2 className="m-0 font-serif text-[26px] font-bold text-navy-900">{t.finalTitle}</h2><p className="mt-1 mb-0 text-[15.5px] text-[#4a3d1c]">{t.finalText}</p></div>
        <Link href={start()} className="btn-navy min-h-12">{t.ctaStart}</Link>
      </section>
    </div>
  );
}
