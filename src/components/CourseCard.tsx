import Link from "next/link";
import { getDict, tr, fmt, type Locale } from "@/lib/i18n";
import { date } from "@/lib/format";
import { FULL_PAYMENT_DISCOUNT, hasPro, headlineFormat, priceOf } from "@/lib/pricing";
import { Price, PriceText } from "@/components/Currency";
import type { CourseWithMeta } from "@/lib/data";

export function CourseCard({ c, locale, level = 3 }: { c: CourseWithMeta; locale: Locale; level?: 2 | 3 }) {
  const t = getDict(locale);
  const H = level === 2 ? "h2" : "h3";
  const head = headlineFormat(c);
  const p = priceOf(c, head);
  const pro = hasPro(c) && head !== "pro" ? priceOf(c, "pro") : null;
  const pct = Math.round(FULL_PAYMENT_DISCOUNT * 100);
  return (
    <article className="card group relative flex flex-col gap-5 p-7 transition-shadow hover:shadow-[0_24px_60px_rgba(15,36,64,.10)] sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-[#e3d3a8] px-3 py-1 font-mono text-[13px] text-gold-700">{c.code}</span>
          {head === "pro" && <span className="rounded-full bg-navy-800 px-3 py-1 text-[12.5px] font-semibold tracking-wide text-gold-300">{t.course.proBadge}</span>}
        </span>
        <span className="text-[13px] text-muted">{tr(c.level, locale)}</span>
      </div>
      <div>
        <H className="font-serif text-[26px] leading-snug font-bold text-navy-900">
          <Link href={`/${locale}/courses/${c.slug}`} className="text-inherit no-underline after:absolute after:inset-0 after:rounded-[18px]">{tr(c.title, locale)}</Link>
        </H>
        <p className="mt-2 text-muted">{tr(c.summary, locale)}</p>
      </div>
      <dl className="grid grid-cols-3 gap-2.5 text-[13.5px]">
        {[[c.hours, t.course.hours], [c.weeks, t.course.weeks], [c.modules.length, t.course.modules]].map(([v, l]) => (
          <div key={String(l)} className="rounded-xl bg-ivory px-3.5 py-3"><dt className="sr-only">{l}</dt><dd><b className="block text-[18px] text-navy-800">{v}</b>{l}</dd></div>
        ))}
      </dl>
      {head === "pro" && c.proMentorHours ? <p className="m-0 text-[13.5px] font-semibold text-gold-700">{fmt(t.course.mentorHours, { n: c.proMentorHours })} · {fmt(t.course.monthsN, { n: p.months })}</p> : null}
      {c.nextGroup && <p className="text-[13.5px] text-navy-800">{fmt(t.home.nextGroup, { date: date(c.nextGroup.startDate, locale) })}</p>}
      <div className="mt-auto flex flex-wrap items-center justify-between gap-4 border-t border-[#eee7d8] pt-5">
        <div>
          <p className="m-0"><span className="font-serif text-[26px] font-bold text-navy-900"><Price amd={p.monthly} locale={locale} /></span> <span className="text-muted">{t.course.perMonth}</span></p>
          <p className="m-0 text-[13px] text-muted"><PriceText tpl={t.course.total} amd={p.total} locale={locale} /> · <PriceText tpl={t.course.fullDiscount} amd={p.full} locale={locale} vars={{ pct }} /></p>
          {pro && <p className="m-0 text-[13px] font-semibold text-gold-700">{t.format.proShort}{locale === "hy" ? "՝ " : ": "}<Price amd={pro.monthly} locale={locale} /> {t.course.perMonth}</p>}
        </div>
        <div className="relative z-10 flex flex-wrap gap-2.5">
          <Link href={`/${locale}/courses/${c.slug}`} className="btn-soft">{t.course.details}</Link>
          <Link href={`/${locale}/enroll/${c.slug}`} className="btn-navy">{t.course.enroll}</Link>
        </div>
      </div>
    </article>
  );
}
