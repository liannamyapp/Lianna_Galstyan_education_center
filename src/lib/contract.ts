import "server-only";
import { sql } from "drizzle-orm";
import { db, s } from "@/db";
import type { L10n } from "@/db/schema";
import { getPage } from "@/lib/data";
import { locales, type Locale } from "@/lib/i18n";
import { date, money } from "@/lib/format";
import { CONTRACT_TEMPLATE } from "@/lib/contract-template";
import { esc } from "@/lib/escape";
import { priceOf } from "@/lib/pricing";
import { withProClauses } from "@/lib/contract-pro";

export type { ContractSnapshotData as ContractSnapshot } from "@/lib/contract-types";

type AppLike = {
  format: string; plan: string; monthlyAmount: number | null; fullAmount: number | null; months: number | null;
  startDate: Date | string | null;
};
type CourseLike = { code: string; title: L10n; hours: number; months: number; priceMonthly: number; priceFull: number | null; priceIndividual: number; priceIndividualFull: number | null; proPriceMonthly?: number | null; proPriceFull?: number | null; proMonths?: number | null; proOnly?: boolean | null; proMentorHours?: number | null };

const FORMAT: Record<Locale, { group: string; individual: string; pro: string }> = {
  hy: { group: "խմբակային", individual: "անհատական", pro: "խմբակային (Pro՝ լրացուցիչ մենթորությամբ)" },
  ru: { group: "групповом", individual: "индивидуальном", pro: "групповом (Pro, с дополнительным наставничеством)" },
  en: { group: "group", individual: "individual", pro: "group (Pro, with additional mentoring)" },
};
const NO_START: Record<Locale, string> = { hy: "կողմերի համաձայնեցրած օրը", ru: "по согласованию сторон", en: "a date agreed by the parties" };

/** Labels shown in the blanks of the public sample. */
export const SAMPLE_BLANKS: Record<Locale, Record<string, string>> = {
  hy: { course: "դասընթացի կոդ և անվանում", hours: "ժամերի քանակ", format: "խմբակային / անհատական / Pro", start: "մեկնարկի ամսաթիվ", price: "գինը և վճարման տարբերակը" },
  ru: { course: "код и название курса", hours: "кол-во", format: "групповом / индивидуальном / Pro", start: "дата старта", price: "цена и вариант оплаты" },
  en: { course: "course code and title", hours: "number of", format: "group / individual / Pro", start: "start date", price: "price and payment plan" },
};

/** The learner's own values for the template, in one language. */
export function contractValues(app: AppLike, course: CourseLike, groupStart: Date | string | null | undefined, l: Locale): Record<string, string> {
  const fmtKey = app.format === "individual" ? "individual" : app.format === "pro" ? "pro" : "group";
  const p = priceOf(course, fmtKey);
  const months = app.months ?? p.months;
  const monthly = app.monthlyAmount ?? p.monthly;
  const full = app.fullAmount ?? p.full;
  const start = groupStart ?? app.startDate;
  const title = course.title[l] || course.title.hy;
  const price = app.plan === "full" && full
    ? { hy: `${money(full, l)}՝ ամբողջ դասընթացի համար միանգամից`, ru: `${money(full, l)} за весь курс единовременно`, en: `${money(full, l)} for the whole course, paid at once` }[l]
    : { hy: `${money(monthly, l)} ամսական × ${months} ամիս (ընդամենը ${money(monthly * months, l)})`, ru: `${money(monthly, l)} в месяц × ${months} мес. (всего ${money(monthly * months, l)})`, en: `${money(monthly, l)} per month × ${months} months (${money(monthly * months, l)} in total)` }[l];
  return {
    course: l === "hy" ? `${course.code} «${title}»` : l === "ru" ? `${course.code} «${title}»` : `${course.code} “${title}”`,
    hours: String(course.hours),
    format: fmtKey === "pro" && course.proMentorHours
      ? { hy: `խմբակային (Pro՝ լրացուցիչ ${course.proMentorHours} ժամ մենթորությամբ)`, ru: `групповом (Pro, с дополнительными ${course.proMentorHours} ч наставничества)`, en: `group (Pro, with ${course.proMentorHours} additional hours of mentoring)` }[l]
      : FORMAT[l][fmtKey],
    start: start ? date(start, l) : NO_START[l],
    price,
  };
}

/** Fills {{key}} placeholders; without values each blank becomes a ⟦label⟧ marker the page draws as a field. */
export function fillContract(template: string, values: Record<string, string> | null, l: Locale) {
  return template.replace(/\{\{(\w+)\}\}/g, (_, k: string) => (values ? values[k] ?? "" : `⟦${SAMPLE_BLANKS[l][k] ?? k}⟧`));
}

/** Turns the sample markers into styled blanks (after markdown rendering). */
export function drawBlanks(html: string) {
  return html.replace(/⟦([^⟧]{1,80})⟧/g, (_, label: string) => `<span class="contract-blank">${label.replace(/[<>&"]/g, "")}</span>`);
}

/** Current contract text: the admin-edited page when it is a template, otherwise the built-in one. */
export async function contractTemplate(): Promise<L10n> {
  const page = await getPage("contract");
  const out = { ...CONTRACT_TEMPLATE } as L10n;
  if (page) for (const l of locales) if (page.body[l]?.includes("{{")) out[l] = page.body[l];
  for (const l of locales) out[l] = withProClauses(out[l], l); // Pro / diploma clauses (Dec 2026), added once if missing
  return out;
}

export async function nextContractNo() {
  // A counter per year that only goes up: a number, once given, is never given again — even if that learner and
  // their contract are later deleted. Starts after the highest number still in the database.
  const year = new Date().getFullYear();
  const prefix = `ՊՄ-${year}-`;
  const key = `contract_seq_${year}`;
  const [{ m }] = await db.select({ m: sql<number>`coalesce(max(substring(${s.applications.contractNo} from '([0-9]+)$')::int), 0)::int` }).from(s.applications).where(sql`${s.applications.contractNo} like ${prefix + "%"}`);
  const rows = await db.execute(sql`
    insert into settings (key, value) values (${key}, jsonb_build_object('n', ${m + 1}::int))
    on conflict (key) do update set value = jsonb_build_object('n', greatest((settings.value->>'n')::int + 1, ${m + 1}::int))
    returning (value->>'n')::int as n`);
  const n = Number((rows as unknown as { rows: { n: number }[] }).rows[0].n);
  return `${prefix}${String(n).padStart(3, "0")}`;
}

/** The Provider's block on the agreement, from site settings. */
export function providerParty(st: { legal: { entity: L10n; tin: string; address: L10n }; contacts: { email: string; phone: string } }, l: Locale, t: Record<string, string>) {
  return {
    name: esc(st.legal.entity[l] || st.legal.entity.hy),
    lines: [esc(t.trading), `${esc(t.tin)} ${esc(st.legal.tin)}`, esc(st.legal.address[l] || st.legal.address.hy), `${esc(st.contacts.email)} · ${esc(st.contacts.phone)}`],
  };
}
