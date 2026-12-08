import type { Metadata } from "next";
import Link from "next/link";
import { fmt, getDict, type Locale } from "@/lib/i18n";
import { money } from "@/lib/format";
import { getSettings } from "@/lib/settings";
import { pageMeta } from "@/lib/seo";
import { Icon } from "@/components/Icon";

export const revalidate = 600;

export async function generateMetadata({ params }: { params: Promise<{ locale: Locale }> }): Promise<Metadata> {
  const { locale } = await params;
  const r = getDict(locale).referral;
  const st = await getSettings();
  return pageMeta({ locale, path: "/referral", title: r.pageTitle, description: fmt(r.pageLead, { percent: st.referral.percent }) });
}

/** Public page of the referral programme: what it gives, how it works, and the binding rules. */
export default async function ReferralInfo({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const t = getDict(locale);
  const r = t.referral;
  const cfg = (await getSettings()).referral;
  const vars = { percent: cfg.percent, days: cfg.holdDays, lessons: cfg.minLessons, min: money(cfg.minWithdraw, locale), every: cfg.withdrawEveryDays };
  return (
    <div className="container-x max-w-[980px] pt-12">
      <section className="card overflow-hidden border-navy-900 bg-navy-900 p-7 text-white sm:p-10">
        <p className="m-0 text-[12.5px] tracking-[0.16em] text-gold-300 uppercase">{r.navLabel}</p>
        <h1 className="mt-2 mb-3 font-serif text-[clamp(28px,5vw,44px)] leading-tight font-bold">{r.title}</h1>
        <p className="m-0 max-w-[680px] text-[16.5px] text-[#dbe3ee]">{fmt(r.pageLead, vars)}</p>
        {!cfg.enabled && <p className="mt-4 mb-0 font-semibold text-gold-300">{r.offTitle}</p>}
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href={`/${locale}/account/referral`} className="btn-gold min-h-12">{r.pageCtaLearner}</Link>
          <Link href={`/${locale}/courses`} className="btn-ghost min-h-12">{r.pageCtaGuest}</Link>
        </div>
      </section>

      <section className="mt-8">
        <h2 className="mb-4 font-serif text-[26px] font-bold text-navy-900">{r.howTitle}</h2>
        <ol className="m-0 grid list-none gap-4 p-0 [grid-template-columns:repeat(auto-fit,minmax(min(210px,100%),1fr))]">
          {r.how.map((x, i) => (
            <li key={i} className="card flex flex-col gap-3 p-5"><span className="flex size-10 items-center justify-center rounded-full bg-gold-500 text-[17px] font-bold text-navy-950">{i + 1}</span><span className="text-[15px] leading-snug">{fmt(x, vars)}</span></li>
          ))}
        </ol>
        <p className="card mt-4 border-gold-500/50 bg-[#fdf7e9] p-5 text-[15px] text-[#4a3d1c]"><Icon name="sparkles" size={18} className="mr-2 inline align-[-3px] text-gold-700" />{r.pageExample}</p>
      </section>

      <section className="mt-8 grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr))]">
        <div className="card p-6">
          <h2 className="m-0 mb-3 text-[19px] font-semibold text-navy-900">{r.pageUse}</h2>
          <ul className="m-0 flex list-none flex-col gap-2.5 p-0">{r.pageUseItems.map((x, i) => <li key={i} className="flex gap-2.5 text-[15px]"><Icon name="check" size={18} className="mt-0.5 flex-none text-[#1f5f33]" />{fmt(x, vars)}</li>)}</ul>
        </div>
        <div className="card p-6">
          <h2 className="m-0 mb-3 text-[19px] font-semibold text-navy-900">{r.pageFriend}</h2>
          <p className="m-0 text-[15px] text-[#3d4757]">{r.pageFriendBody}</p>
          <Link href={`/${locale}/register`} className="btn-navy mt-4 min-h-11">{t.nav.register}</Link>
        </div>
      </section>

      <section id="rules" className="card mt-8 scroll-mt-24 p-6 sm:p-9">
        <h2 className="m-0 mb-4 font-serif text-[24px] font-bold text-navy-900">{r.rulesTitle}</h2>
        <ol className="m-0 flex flex-col gap-3 pl-5 text-[15px] leading-relaxed text-[#3d4757]">{r.rules.map((x, i) => <li key={i}>{fmt(x, vars)}</li>)}</ol>
      </section>
    </div>
  );
}
