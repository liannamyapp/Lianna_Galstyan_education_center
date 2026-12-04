import { getCourses, getFaqs } from "@/lib/data";
import { getDict, tr, type Locale } from "@/lib/i18n";
import { money } from "@/lib/format";
import { formatsOf, priceOf } from "@/lib/pricing";
import type { QuickAnswer } from "./ChatWidget";
import { ChatLazy } from "./ChatLazy";

const plain = (md: string) => md.replace(/\*\*|__|`|#+\s/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").trim();

/** The site chat: quick answers come from the live course list and the admin's FAQ. */
export async function Chat({ locale }: { locale: Locale }) {
  const t = getDict(locale).chat;
  const [courses, faqs] = await Promise.all([getCourses(), getFaqs()]);
  const quick: QuickAnswer[] = [];
  if (courses.length) {
    quick.push({
      q: t.courses,
      a: courses.map((c) => {
        const sep = locale === "hy" ? "՝" : ":";
        const parts = formatsOf(c).map((f) => {
          const p = priceOf(c, f);
          const name = f === "group" ? "" : `${f === "pro" ? "Pro" : t.individual}${sep} `;
          return `${name}${money(p.monthly, locale)} / ${t.perMonth} × ${p.months} ${t.months}`;
        });
        return `${c.code} · ${tr(c.title, locale)} — ${parts.join("; ")}`;
      }).join("\n\n"),
      link: { href: `/${locale}/courses`, label: t.allCourses },
    });
  }
  quick.push({ q: t.howTo, a: t.howToAnswer, link: { href: `/${locale}/courses`, label: t.allCourses } });
  for (const f of faqs.slice(0, 4)) {
    const q = tr(f.question, locale), a = plain(tr(f.answer, locale));
    if (q && a) quick.push({ q, a: a.length > 700 ? a.slice(0, 700) + "…" : a });
  }
  return <ChatLazy locale={locale} t={t} quick={quick} />;
}
