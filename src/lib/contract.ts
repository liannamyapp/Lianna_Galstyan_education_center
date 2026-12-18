import "server-only";
import { sql } from "drizzle-orm";
import { db, s } from "@/db";
import type { L10n } from "@/db/schema";
import { getPage } from "@/lib/data";
import { getSettings } from "@/lib/settings";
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
  const [page, st] = await Promise.all([getPage("contract"), getSettings()]);
  const out = { ...CONTRACT_TEMPLATE } as L10n;
  if (page) for (const l of locales) if (page.body[l]?.includes("{{")) out[l] = page.body[l];
  for (const l of locales) out[l] = withBankClause(withProClauses(out[l], l), l, st); // Pro / diploma clauses (Dec 2026) and the bank account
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

type LegalLike = { legal: { entity: L10n; tin: string; address: L10n; brand: string; bankName: L10n; account: string; signer: L10n; signatureUrl: string; sealUrl: string }; contacts: { email: string; phone: string } };

/** The Provider's block on the agreement, from site settings: ALTA Academy, TIN, address, bank account, director. */
export function providerParty(st: LegalLike, l: Locale, t: Record<string, string>) {
  const g = st.legal;
  return {
    name: esc(g.brand || "ALTA Academy"),
    lines: [
      esc(g.entity[l] || g.entity.hy), // the legal person behind the brand (ALTA Academy has no registration of its own)
      `${esc(t.tin)} ${esc(g.tin)}`,
      esc(g.address[l] || g.address.hy),
      ...(g.account ? [`${esc(t.account)} ${esc(g.account)} · ${esc(g.bankName[l] || g.bankName.hy)}`] : []),
      esc(g.signer[l] || g.signer.hy),
      `${esc(st.contacts.email)} · ${esc(st.contacts.phone)}`,
    ],
    signer: `${esc(g.entity[l] || g.entity.hy)}<br />${esc(g.signer[l] || g.signer.hy)}`,
    // the founder's signature and the ԱՁ seal are built in; an image set in the admin settings replaces them
    signatureUrl: g.signatureUrl || "/cert/founder-signature.png",
    sealUrl: g.sealUrl || "/cert/ae-seal.png",
  };
}

const BANK_CLAUSE: Record<Locale, (bank: string, acc: string) => string> = {
  hy: (b, a) => `4.1. Վճարումը կատարվում է կայքում՝ բանկային քարտով կամ Idram-ով, կամ անկանխիկ փոխանցմամբ Կատարողի ընթացիկ հաշվին՝ ${b}, հ/հ ${a}։ Փոխանցման նպատակում նշվում են պայմանագրի համարը և Պատվիրատուի (ունկնդրի) անունը, ազգանունը։`,
  ru: (b, a) => `4.1. Оплата производится на сайте банковской картой или Idram либо безналичным переводом на текущий счёт Исполнителя: ${b}, р/с ${a}. В назначении платежа указываются номер договора и имя, фамилия Заказчика (слушателя).`,
  en: (b, a) => `4.1. Payment is made on the website by bank card or Idram, or by bank transfer to the Provider's current account: ${b}, account No. ${a}. The payment reference must state the agreement number and the Client's (learner's) full name.`,
};
/** Clause 4.1 with the Provider's current account, so a learner may also pay by ordinary bank transfer. */
export function withBankClause(text: string, l: Locale, st: LegalLike) {
  if (!st.legal.account) return text;
  return text.replace(/^4\.1\. .*$/m, BANK_CLAUSE[l](st.legal.bankName[l] || st.legal.bankName.hy, st.legal.account));
}
