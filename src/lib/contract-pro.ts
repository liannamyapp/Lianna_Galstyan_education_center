/**
 * Pro-track (mentoring) and diploma clauses added to the agreement in Dec 2026.
 * Each entry is inserted right before the given section heading; `mark` tells whether it is already there.
 */
import type { Locale } from "@/lib/i18n";

type Ins = { before: string; text: string; mark: string };

export const CONTRACT_PRO_CLAUSES: Record<Locale, Ins[]> = {
  hy: [
    { before: "### 2.", mark: "1.3.", text: "1.3. Pro ձևաչափում դասընթացին ավելանում է մենթորության փուլ՝ անհատական հանդիպումներ, կոդի վերանայում, ավարտական նախագծի ղեկավարում, պորտֆոլիոյի և հարցազրույցների պատրաստություն։ Մենթորությունը լրացուցիչ ծառայություն է և երաշխավորված կրթական ծրագրի մաս չէ։ Մենթորության ժամերը նշված են 1.1 կետում, իսկ հանդիպումների օրերն ու ժամերը համաձայնեցվում են կողմերի միջև։" },
    { before: "### 4.", mark: "3.3.", text: "3.3. Ամբողջ գումարը միանգամից վճարելու դեպքում գինը ներառում է կայքում նշված զեղչը։" },
    { before: "### 8.", mark: "7.3.", text: "7.3. Pro ձևաչափում, 7.1 կետի պայմաններից բացի, մենթորական հանդիպումների առնվազն 80%-ին մասնակցելու և ավարտական նախագիծը պաշտպանելու դեպքում Պատվիրատուն ստանում է նաև ALTA Academy-ի մասնագիտական դիպլոմ։ Դիպլոմը Կատարողի կողմից տրվող փաստաթուղթ է և չի փոխարինում պետական կրթական փաստաթղթին։\n\n7.4. Մի քանի դասընթացից բաղկացած ուղու (օրինակ՝ Full-stack Pro) դեպքում վկայականը տրվում է յուրաքանչյուր դասընթացի համար առանձին։" },
    { before: "### 9.", mark: "8.6.", text: "8.6. Pro ձևաչափում մենթորության փուլում պայմանագիրը լուծելիս վերադարձվում է ընթացիկ վճարված ժամանակահատվածի չանցկացված մենթորական հանդիպումների արժեքը։ Մենթորական հանդիպումները տեղափոխելու կամ չեղարկելու համար գործում է 6.3 կետը։" },
  ],
  ru: [
    { before: "### 2.", mark: "1.3.", text: "1.3. В формате Pro к курсу добавляется этап наставничества: индивидуальные встречи, code review, руководство выпускным проектом, подготовка портфолио и к собеседованиям. Наставничество является дополнительной услугой и не входит в рекомендованную образовательную программу. Часы наставничества указаны в п. 1.1, а дни и время встреч согласуются сторонами." },
    { before: "### 4.", mark: "3.3.", text: "3.3. При оплате всей суммы сразу цена включает скидку, указанную на сайте." },
    { before: "### 8.", mark: "7.3.", text: "7.3. В формате Pro, помимо условий п. 7.1, при участии не менее чем в 80% встреч с наставником и защите выпускного проекта Заказчик получает также профессиональный диплом ALTA Academy. Диплом является документом Исполнителя и не заменяет государственный документ об образовании.\n\n7.4. Если трек состоит из нескольких курсов (например, Full-stack Pro), сертификат выдаётся отдельно по каждому курсу." },
    { before: "### 9.", mark: "8.6.", text: "8.6. При расторжении договора на этапе наставничества в формате Pro возвращается стоимость непроведённых встреч с наставником текущего оплаченного периода. Для переноса или отмены встреч с наставником действует п. 6.3." },
  ],
  en: [
    { before: "### 2.", mark: "1.3.", text: "1.3. In the Pro format a mentoring stage is added to the course: one-to-one sessions, code review, supervision of the final project, portfolio and interview preparation. Mentoring is an additional service and is not part of the endorsed education programme. The mentoring hours are stated in clause 1.1; session days and times are agreed between the parties." },
    { before: "### 4.", mark: "3.3.", text: "3.3. When the full amount is paid at once, the price includes the discount shown on the website." },
    { before: "### 8.", mark: "7.3.", text: "7.3. In the Pro format, in addition to the conditions of clause 7.1, the Client who attends at least 80% of mentoring sessions and defends the final project also receives an ALTA Academy professional diploma. The diploma is a document issued by the Provider and does not replace a state education document.\n\n7.4. For a track made of several courses (e.g. Full-stack Pro), a certificate is issued for each course separately." },
    { before: "### 9.", mark: "8.6.", text: "8.6. If the Agreement is terminated during the mentoring stage of the Pro format, the cost of mentoring sessions not yet held in the current paid period is refunded. Clause 6.3 applies to moving or cancelling mentoring sessions." },
  ],
};

/** Inserts the Pro clauses that are still missing. Text the admin changed elsewhere stays as it is. */
export function withProClauses(body: string, l: Locale): string {
  let out = body;
  for (const c of CONTRACT_PRO_CLAUSES[l]) {
    if (out.includes(c.mark)) continue;
    const i = out.indexOf(c.before);
    if (i < 0) continue;
    out = `${out.slice(0, i)}${c.text}\n\n${out.slice(i)}`;
  }
  return out;
}
