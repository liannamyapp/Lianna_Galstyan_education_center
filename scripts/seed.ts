/* Initial content. Safe to re-run: existing records are never overwritten. */
import "dotenv/config";
import { and, eq, sql } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { db, s } from "../src/db";
import { CONTRACT_TEMPLATE } from "../src/lib/contract-template";
import MODULE_OUTCOMES from "./module-outcomes.json";

const L = (hy: string, ru: string, en: string) => ({ hy, ru, en });
const LL = (hy: string[], ru: string[], en: string[]) => ({ hy, ru, en });
const LEGACY_TITLES: Record<string, string> = {
  "frontend:Մ2": "CSS, Flexbox, Grid և ադապտիվ դիզայն", "frontend:Մ5": "Git, GitHub և մշակողի գործիքներ", "frontend:Մ6": "React",
  "backend-nodejs:Մ1": "Node.js-ի հիմունքներ", "backend-nodejs:Մ2": "Express և REST API", "backend-nodejs:Մ3": "Տվյալների բազաներ՝ SQL և PostgreSQL",
  "backend-nodejs:Մ4": "Նույնականացում և անվտանգություն", "backend-nodejs:Մ5": "Ինտեգրացիաներ և WhatsApp API", "backend-nodejs:Մ6": "Թեստավորում և տեղակայում",
};

async function main() {
  const email = (process.env.ADMIN_EMAIL || "").toLowerCase().trim();
  const password = process.env.ADMIN_PASSWORD || "";
  if (email && password) {
    const admins = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.role, "ADMIN")).limit(1);
    // Only bootstrap the first admin. Once an admin exists (even if they later change their email
    // or password in the profile), the env values are never used again.
    if (!admins.length) {
      const ex = await db.select().from(s.users).where(eq(s.users.email, email)).limit(1);
      if (!ex.length) await db.insert(s.users).values({ email, name: "Լիաննա Գալստյան", passwordHash: await bcrypt.hash(password, 11), role: "ADMIN" });
      else await db.update(s.users).set({ role: "ADMIN" }).where(eq(s.users.id, ex[0].id));
      console.log("✓ admin", email);
    }
  } else console.warn("! ADMIN_EMAIL / ADMIN_PASSWORD not set — admin not created");

  // Nov 2026: the test learner «Եվա Սահակյան» was made an admin by mistake — back to learner (only while another admin exists)
  {
    const admins = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.role, "ADMIN"));
    if (admins.length > 1) {
      const r = await db.update(s.users).set({ role: "STUDENT" }).where(and(eq(s.users.email, "liana.galstyan.87@mail.ru"), eq(s.users.role, "ADMIN"))).returning({ id: s.users.id });
      if (r.length) console.log("✓ Eva Sahakyan is a learner again");
    }
  }

  // Nov 18, 2026 — one-time reset requested by the owner: everything so far was testing. Removes all learners and their
  // data, every certificate (numbering restarts at 001), all applications/payments/reviews (admins' test ones too),
  // CRM leads, messages and subscribers. Courses, groups, schedule, pages, blog, settings and admin accounts stay.
  {
    const FLAG = "reset_test_data_2026_11_18";
    const [done] = await db.select().from(s.settings).where(eq(s.settings.key, FLAG)).limit(1);
    if (!done) {
      await db.transaction(async (tx) => {
        await tx.delete(s.certificates);
        await tx.delete(s.reviews);
        await tx.delete(s.payments);
        await tx.delete(s.applications);
        await tx.delete(s.crmTasks);
        await tx.delete(s.leadActivities);
        await tx.delete(s.leads);
        await tx.delete(s.messages);
        await tx.delete(s.subscribers);
        await tx.delete(s.lessons).where(sql`${s.lessons.userId} is not null`); // individual lessons of removed learners
        await tx.delete(s.users).where(eq(s.users.role, "STUDENT")); // tokens cascade
        await tx.delete(s.tokens);
        await tx.execute(sql`select setval(pg_get_serial_sequence('payments', 'order_no'), 1, false)`);
        await tx.insert(s.settings).values({ key: FLAG, value: { at: new Date().toISOString() } });
      });
      console.log("✓ test data removed — certificates start at 001");
    }
  }

  // Nov 18, 2026 (evening) — second reset after more testing: numbering of certificates, contracts and payments
  // restarts at 001 again, as if no learner had ever registered. Same scope as the reset above.
  {
    const FLAG = "reset_test_data_2026_11_18_b";
    const [done] = await db.select().from(s.settings).where(eq(s.settings.key, FLAG)).limit(1);
    if (!done) {
      await db.transaction(async (tx) => {
        await tx.delete(s.grades);
        await tx.delete(s.attendance);
        await tx.delete(s.assessments);
        await tx.delete(s.journalSessions);
        await tx.delete(s.certificates);
        await tx.delete(s.reviews);
        await tx.delete(s.payments);
        await tx.delete(s.applications);
        await tx.delete(s.crmTasks);
        await tx.delete(s.leadActivities);
        await tx.delete(s.leads);
        await tx.delete(s.messages);
        await tx.delete(s.subscribers);
        await tx.delete(s.lessons).where(sql`${s.lessons.userId} is not null`);
        await tx.delete(s.users).where(eq(s.users.role, "STUDENT"));
        await tx.delete(s.tokens);
        await tx.delete(s.settings).where(sql`${s.settings.key} like 'contract_seq_%'`); // contract counter back to 001
        await tx.execute(sql`select setval(pg_get_serial_sequence('payments', 'order_no'), 1, false)`);
        await tx.insert(s.settings).values({ key: FLAG, value: { at: new Date().toISOString() } });
      });
      console.log("✓ test data removed again — certificates and contracts start at 001");
    }
  }
  // Nov 20, 2026 — final reset before going live: every test learner, application, contract, payment, journal entry,
  // certificate (the register starts at 001), review, chat, CRM record and subscriber is removed.
  // Kept: admin accounts, courses, groups, lessons, FAQ, pages, posts, settings, CRM templates and campaigns.
  {
    const FLAG = "reset_test_data_2026_11_20";
    const [done] = await db.select().from(s.settings).where(eq(s.settings.key, FLAG)).limit(1);
    if (!done) {
      await db.transaction(async (tx) => {
        await tx.delete(s.grades);
        await tx.delete(s.attendance);
        await tx.delete(s.assessments);
        await tx.delete(s.journalSessions);
        await tx.delete(s.certificates);
        await tx.delete(s.reviews);
        await tx.delete(s.payments);
        await tx.delete(s.applications);
        await tx.delete(s.chatMessages);
        await tx.delete(s.chatThreads);
        await tx.delete(s.crmTasks);
        await tx.delete(s.leadActivities);
        await tx.delete(s.leads);
        await tx.delete(s.messages);
        await tx.delete(s.subscribers);
        await tx.delete(s.lessons).where(sql`${s.lessons.userId} is not null`);
        await tx.delete(s.users).where(eq(s.users.role, "STUDENT"));
        await tx.delete(s.tokens);
        await tx.delete(s.settings).where(sql`${s.settings.key} like 'contract_seq_%'`);
        await tx.execute(sql`select setval(pg_get_serial_sequence('payments', 'order_no'), 1, false)`);
        await tx.insert(s.settings).values({ key: FLAG, value: { at: new Date().toISOString() } });
      });
      console.log("✓ test data removed — the site starts from zero (certificates, contracts, payments at 001)");
    }
  }
  // Nov 22, 2026 — second reset before going live (after more testing): every test learner, application, contract, payment, journal entry,
  // certificate (the register starts at 001), review, chat, CRM record and subscriber is removed.
  // Kept: admin accounts, courses, groups, lessons, FAQ, pages, posts, settings, CRM templates and campaigns.
  {
    const FLAG = "reset_test_data_2026_11_22";
    const [done] = await db.select().from(s.settings).where(eq(s.settings.key, FLAG)).limit(1);
    if (!done) {
      await db.transaction(async (tx) => {
        await tx.delete(s.grades);
        await tx.delete(s.attendance);
        await tx.delete(s.assessments);
        await tx.delete(s.journalSessions);
        await tx.delete(s.certificates);
        await tx.delete(s.reviews);
        await tx.delete(s.payments);
        await tx.delete(s.applications);
        await tx.delete(s.chatMessages);
        await tx.delete(s.chatThreads);
        await tx.delete(s.crmTasks);
        await tx.delete(s.leadActivities);
        await tx.delete(s.leads);
        await tx.delete(s.messages);
        await tx.delete(s.subscribers);
        await tx.delete(s.lessons).where(sql`${s.lessons.userId} is not null`);
        await tx.delete(s.users).where(eq(s.users.role, "STUDENT"));
        await tx.delete(s.tokens);
        await tx.delete(s.settings).where(sql`${s.settings.key} like 'contract_seq_%'`);
        await tx.execute(sql`select setval(pg_get_serial_sequence('payments', 'order_no'), 1, false)`);
        await tx.insert(s.settings).values({ key: FLAG, value: { at: new Date().toISOString() } });
      });
      console.log("✓ test data removed — the site starts from zero (certificates, contracts, payments at 001)");
    }
  }
  // Nov 22, 2026 (afternoon) — third reset after the admin's own tests; also clears notifications and cached PDFs: every test learner, application, contract, payment, journal entry,
  // certificate (the register starts at 001), review, chat, CRM record and subscriber is removed.
  // Kept: admin accounts, courses, groups, lessons, FAQ, pages, posts, settings, CRM templates and campaigns.
  {
    const FLAG = "reset_test_data_2026_11_22_pm";
    const [done] = await db.select().from(s.settings).where(eq(s.settings.key, FLAG)).limit(1);
    if (!done) {
      await db.transaction(async (tx) => {
        await tx.delete(s.grades);
        await tx.delete(s.attendance);
        await tx.delete(s.assessments);
        await tx.delete(s.journalSessions);
        await tx.delete(s.notifications);
        await tx.delete(s.pdfCache);
        await tx.delete(s.certificates);
        await tx.delete(s.reviews);
        await tx.delete(s.payments);
        await tx.delete(s.applications);
        await tx.delete(s.chatMessages);
        await tx.delete(s.chatThreads);
        await tx.delete(s.crmTasks);
        await tx.delete(s.leadActivities);
        await tx.delete(s.leads);
        await tx.delete(s.messages);
        await tx.delete(s.subscribers);
        await tx.delete(s.lessons).where(sql`${s.lessons.userId} is not null`);
        await tx.delete(s.users).where(eq(s.users.role, "STUDENT"));
        await tx.delete(s.tokens);
        await tx.delete(s.settings).where(sql`${s.settings.key} like 'contract_seq_%'`);
        await tx.execute(sql`select setval(pg_get_serial_sequence('payments', 'order_no'), 1, false)`);
        await tx.insert(s.settings).values({ key: FLAG, value: { at: new Date().toISOString() } });
      });
      console.log("✓ test data removed — the site starts from zero (certificates, contracts, payments at 001)");
    }
  }
  // Nov 20, 2026 — the academy's phone number changes from 077 053446 to 041 017066 everywhere it was saved
  // (contacts, WhatsApp link, pages, posts, FAQ, CRM templates, course texts). Any spacing of the old number is matched.
  {
    const FLAG = "phone_change_2026_11_20";
    const [done] = await db.select().from(s.settings).where(eq(s.settings.key, FLAG)).limit(1);
    if (!done) {
      const OLD = "7[ -]?7[ -]?0[ -]?5[ -]?3[ -]?4[ -]?4[ -]?6";
      const fix = (col: string) => `regexp_replace(regexp_replace(regexp_replace(${col}, '\\+374[ -]?\\(?${OLD}\\)?', '+374 41 017066', 'g'), '374${OLD}', '37441017066', 'g'), '0?${OLD}', '041 017066', 'g')`;
      for (const [table, col] of [["settings", "value"], ["pages", "body"], ["pages", "title"], ["posts", "body"], ["posts", "excerpt"], ["faqs", "answer"], ["crm_templates", "body"], ["courses", "description"]] as const) {
        try {
          await db.execute(sql.raw(`update ${table} set ${col} = (${fix(`${col}::text`)})::jsonb where ${col}::text ~ '${OLD}'`));
        } catch {
          try { await db.execute(sql.raw(`update ${table} set ${col} = ${fix(col)} where ${col} ~ '${OLD}'`)); } catch { /* column absent or not text */ }
        }
      }
      await db.insert(s.settings).values({ key: FLAG, value: { at: new Date().toISOString() } });
      console.log("✓ phone number changed to 041 017066");
    }
  }
  // Certificate supplement: learning outcomes of the endorsed programmes' modules (from the official forms)
  for (const [code, rows] of Object.entries(MODULE_OUTCOMES as Record<string, { hy: string; en: string }[]>)) {
    const [c] = await db.select({ id: s.courses.id }).from(s.courses).where(eq(s.courses.code, code)).limit(1);
    if (!c) continue;
    const mods = await db.select().from(s.courseModules).where(eq(s.courseModules.courseId, c.id)).orderBy(s.courseModules.order);
    for (const [i, m] of mods.entries()) if (!m.outcomes && rows[i]) await db.update(s.courseModules).set({ outcomes: { hy: rows[i].hy, en: rows[i].en } }).where(eq(s.courseModules.id, m.id));
  }
  // One-time move of the public/notification e-mail to the academy address (Nov 2026)
  await db.execute(sql`update settings set value = replace(value::text, 'galstyan.liana.87@gmail.com', 'altaacademy666@gmail.com')::jsonb where value::text like '%galstyan.liana.87@gmail.com%'`);
  await db.execute(sql`update pages set body = replace(body::text, 'galstyan.liana.87@gmail.com', 'altaacademy666@gmail.com')::jsonb where body::text like '%galstyan.liana.87@gmail.com%'`);
  // One-time move of the public/notification e-mail to the domain address info@altaacademy.am (Dec 2026)
  await db.execute(sql`update settings set value = replace(value::text, 'altaacademy666@gmail.com', 'info@altaacademy.am')::jsonb where value::text like '%altaacademy666@gmail.com%'`);
  await db.execute(sql`update pages set body = replace(body::text, 'altaacademy666@gmail.com', 'info@altaacademy.am')::jsonb where body::text like '%altaacademy666@gmail.com%'`);

  await db.insert(s.directions).values({
    slug: "programming", icon: "code", order: 1,
    title: L("Ծրագրավորում", "Программирование", "Programming"),
    description: L("Վեբ ծրագրավորում զրոյից՝ ֆրոնթենդ և բեքենդ, իրական նախագծերով։", "Веб-разработка с нуля — фронтенд и бэкенд, на реальных проектах.", "Web development from scratch — frontend and backend, with real projects."),
  }).onConflictDoNothing();
  const [dir] = await db.select().from(s.directions).where(eq(s.directions.slug, "programming"));

  const courses = [
    {
      slug: "frontend", code: "ՖՎԾ-01", order: 1, hours: 84, theoryHours: 24, practiceHours: 60, weeks: 14, lessonsPerWeek: 3, priceMonthly: 50000, priceFull: 175000, priceIndividual: 125000, months: 4, minAge: 16,
      title: L("Ֆրոնթենդ վեբ ծրագրավորում", "Фронтенд веб-разработка", "Frontend Web Development"),
      summary: L("HTML, CSS, JavaScript և React՝ զրոյից մինչև սեփական ադապտիվ վեբ հավելված։", "HTML, CSS, JavaScript и React — с нуля до собственного адаптивного веб-приложения.", "HTML, CSS, JavaScript and React — from zero to your own responsive web app."),
      description: L(
        "Դասընթացը նախատեսված է նրանց համար, ովքեր ցանկանում են զրոյից սովորել ժամանակակից ֆրոնթենդ ծրագրավորում։ Յուրաքանչյուր դաս կառուցված է «տեսություն + գործնական առաջադրանք» սկզբունքով, իսկ ավարտին դուք ներկայացնում եք սեփական նախագիծը, որը կարող եք ավելացնել ձեր փորձապանակում։\n\nԴասերն անցնում են կենդանի առցանց ձևաչափով՝ մինչև 12 հոգանոց խմբերով, բոլոր դասերը ձայնագրվում են։",
        "Курс для тех, кто хочет с нуля освоить современную фронтенд-разработку. Каждое занятие построено по принципу «теория + практическое задание», а в конце вы защищаете собственный проект для портфолио.\n\nЗанятия проходят вживую онлайн в группах до 12 человек, все уроки записываются.",
        "A course for those who want to learn modern frontend development from scratch. Every lesson follows a “theory + hands-on task” format, and at the end you present your own portfolio project.\n\nLessons are live online in groups of up to 12, and every lesson is recorded."
      ),
      level: L("Սկսնակ", "Начальный", "Beginner"),
      requirements: L("Համակարգչից օգտվելու հիմնական հմտություններ, համակարգիչ՝ ինտերնետ կապով։ Նախնական գիտելիքներ պետք չեն։", "Базовые навыки работы с компьютером, компьютер с интернетом. Предварительные знания не нужны.", "Basic computer skills and a computer with internet. No prior knowledge needed."),
      outcomes: {
        hy: ["Կառուցել ադապտիվ վեբ էջեր HTML-ով և CSS-ով", "Գրել JavaScript ծրագրեր և աշխատել DOM-ի հետ", "Աշխատել API-ների և ասինխրոն կոդի հետ", "Ստեղծել React հավելվածներ կոմպոնենտներով", "Օգտվել Git-ից և GitHub-ից", "Ներկայացնել ավարտական նախագիծ"],
        ru: ["Верстать адаптивные страницы на HTML и CSS", "Писать программы на JavaScript и работать с DOM", "Работать с API и асинхронным кодом", "Создавать React-приложения на компонентах", "Пользоваться Git и GitHub", "Защитить выпускной проект"],
        en: ["Build responsive pages with HTML and CSS", "Write JavaScript and work with the DOM", "Work with APIs and asynchronous code", "Create component-based React apps", "Use Git and GitHub", "Present a final project"],
      },
      modules: [
        ["Մ1", 10, L("Վեբի հիմունքներ և HTML", "Основы веба и HTML", "Web basics and HTML")],
        ["Մ2", 14, L("CSS և հարմարվող ձևավորում", "CSS и адаптивная вёрстка", "CSS and responsive design")],
        ["Մ3", 16, L("JavaScript-ի հիմունքներ", "Основы JavaScript", "JavaScript fundamentals")],
        ["Մ4", 12, L("DOM, իրադարձություններ և ասինխրոն JavaScript", "DOM, события и асинхронный JavaScript", "DOM, events and asynchronous JavaScript")],
        ["Մ5", 4, L("Git, GitHub և կայքի հրապարակում", "Git, GitHub и публикация сайта", "Git, GitHub and publishing a site")],
        ["Մ6", 16, L("React-ի հիմունքներ", "Основы React", "React fundamentals")],
        ["Մ7", 12, L("Ավարտական նախագիծ", "Выпускной проект", "Final project")],
      ] as const,
    },
    {
      slug: "backend-nodejs", code: "ԲՎԾ-01", order: 2, hours: 60, theoryHours: 18, practiceHours: 42, weeks: 10, lessonsPerWeek: 3, priceMonthly: 50000, priceFull: 125000, priceIndividual: 125000, months: 3, minAge: 16,
      title: L("Բեքենդ ծրագրավորում Node.js-ով", "Бэкенд-разработка на Node.js", "Backend Development with Node.js"),
      summary: L("Node.js, Express, REST API, PostgreSQL, Prisma և անվտանգություն՝ աշխատող սերվերային հավելված։", "Node.js, Express, REST API, PostgreSQL, Prisma и безопасность — рабочее серверное приложение.", "Node.js, Express, REST APIs, PostgreSQL, Prisma and security — a working server application."),
      description: L(
        "Դասընթացը նրանց համար է, ովքեր արդեն տիրապետում են JavaScript-ի հիմունքներին և ցանկանում են ստեղծել սերվերային հավելվածներ։ Կսովորեք կառուցել REST API, աշխատել տվյալների բազաների հետ, ապահովել նույնականացում և անվտանգություն, թեստավորել և հրապարակել սերվերային հավելվածը։\n\nԱվարտին ներկայացնում եք ամբողջական բեքենդ նախագիծ։",
        "Курс для тех, кто уже знает основы JavaScript и хочет создавать серверные приложения. Вы научитесь строить REST API, работать с базами данных, делать аутентификацию и защиту, тестировать и публиковать серверное приложение.\n\nВ конце вы защищаете полноценный бэкенд-проект.",
        "For those who already know JavaScript basics and want to build server applications. You will learn to build REST APIs, work with databases, implement authentication and security, then test and deploy a server application.\n\nYou finish by presenting a complete backend project."
      ),
      level: L("Միջին", "Средний", "Intermediate"),
      requirements: L("JavaScript-ի հիմունքների իմացություն (օր.՝ ՖՎԾ-01 դասընթացի Մ3–Մ4 մոդուլների մակարդակով)։", "Знание основ JavaScript (например, на уровне модулей М3–М4 курса ФВЦ-01).", "Knowledge of JavaScript basics (e.g. modules M3–M4 of the Frontend course)."),
      outcomes: {
        hy: ["Գրել սերվերային կոդ Node.js-ով", "Կառուցել REST API Express-ով", "Աշխատել PostgreSQL-ի և SQL-ի հետ", "Իրականացնել նույնականացում և անվտանգություն", "Աշխատել Prisma ORM-ի և MongoDB-ի հետ", "Տեղակայել նախագիծը սերվերում"],
        ru: ["Писать серверный код на Node.js", "Строить REST API на Express", "Работать с PostgreSQL и SQL", "Реализовать аутентификацию и безопасность", "Работать с Prisma ORM и MongoDB", "Развернуть проект на сервере"],
        en: ["Write server code with Node.js", "Build REST APIs with Express", "Work with PostgreSQL and SQL", "Implement authentication and security", "Work with Prisma ORM and MongoDB", "Deploy a project to a server"],
      },
      modules: [
        ["Մ1", 8, L("Node.js-ի հիմունքներ և npm", "Основы Node.js и npm", "Node.js fundamentals and npm")],
        ["Մ2", 14, L("HTTP, REST և Express", "HTTP, REST и Express", "HTTP, REST and Express")],
        ["Մ3", 12, L("Տվյալների բազաներ և SQL (PostgreSQL)", "Базы данных и SQL (PostgreSQL)", "Databases and SQL (PostgreSQL)")],
        ["Մ4", 6, L("ORM (Prisma) և MongoDB-ի հիմունքներ", "ORM (Prisma) и основы MongoDB", "ORM (Prisma) and MongoDB basics")],
        ["Մ5", 8, L("Նույնականացում և անվտանգություն", "Аутентификация и безопасность", "Authentication and security")],
        ["Մ6", 4, L("Թեստավորում և հրապարակում", "Тестирование и публикация", "Testing and deployment")],
        ["Մ7", 8, L("Ավարտական նախագիծ", "Выпускной проект", "Final project")],
      ] as const,
    },
  ];

  for (const { modules, ...c } of courses) {
    const ins = await db.insert(s.courses).values({ ...c, directionId: dir.id, certificateUrl: "/images/certificate-sample.webp" }).onConflictDoNothing().returning();
    if (ins.length) {
      await db.insert(s.courseModules).values(modules.map(([code, hours, title], i) => ({ courseId: ins[0].id, code, hours, title, order: i })));
      console.log("✓ course", c.code);
    }
  }

  // AI direction and courses (programs ԱԲՀ-01, ԱԲՄ-01, ԱԲԾ-01 submitted to the Ministry).
  await db.insert(s.directions).values({
    slug: "ai", icon: "sparkles", order: 2,
    title: L("Արհեստական բանականություն", "Искусственный интеллект", "Artificial Intelligence"),
    description: L("AI գործիքներ աշխատանքի, բիզնեսի և ծրագրավորման համար՝ գործնական առաջադրանքներով։", "AI-инструменты для работы, бизнеса и программирования — с практическими заданиями.", "AI tools for work, business and programming — with hands-on practice."),
  }).onConflictDoNothing();
  const [aiDir] = await db.select().from(s.directions).where(eq(s.directions.slug, "ai"));

  const aiCourses = [
    {
      slug: "ai-for-everyone", code: "ԱԲՀ-01", order: 3, hours: 36, theoryHours: 12, practiceHours: 24, weeks: 6, lessonsPerWeek: 2, priceMonthly: 32500, priceFull: 65000, priceIndividual: 125000, months: 2, minAge: 16,
      title: L("Արհեստական բանականության գործիքներ բոլորի համար", "AI-инструменты для всех", "AI Tools for Everyone"),
      summary: L("ChatGPT, Claude, Gemini և այլ AI գործիքներ աշխատանքի, ուսման և առօրյայի համար՝ առանց ծրագրավորման։", "ChatGPT, Claude, Gemini и другие AI-инструменты для работы, учёбы и жизни — без программирования.", "ChatGPT, Claude, Gemini and other AI tools for work, study and everyday life — no coding needed."),
      description: L(
        "Դասընթացը նախատեսված է բոլոր նրանց համար, ովքեր ցանկանում են արհեստական բանականության գործիքներն օգտագործել ամեն օր՝ արդյունավետ, քննադատաբար և անվտանգ։ Կսովորեք ճիշտ հարցումներ (prompt) կազմել, AI-ով գրել նամակներ և փաստաթղթեր, աշխատել աղյուսակների ու ներկայացումների հետ, ստեղծել պատկերներ, ձայն և կարճ վիդեոներ, ինչպես նաև ստուգել AI-ի տված տեղեկատվությունը։\n\nԴասերն անցնում են կենդանի առցանց ձևաչափով՝ մինչև 12 հոգանոց խմբերով, շաբաթը 2 անգամ, բոլոր դասերը ձայնագրվում են։",
        "Курс для всех, кто хочет каждый день пользоваться инструментами искусственного интеллекта — эффективно, критично и безопасно. Вы научитесь составлять запросы (промпты), писать с помощью AI письма и документы, работать с таблицами и презентациями, создавать изображения, озвучку и короткие видео, а также проверять информацию от AI.\n\nЗанятия проходят вживую онлайн в группах до 12 человек 2 раза в неделю, все уроки записываются.",
        "A course for anyone who wants to use artificial intelligence tools every day — effectively, critically and safely. You will learn to write good prompts, draft emails and documents with AI, work with spreadsheets and presentations, create images, voice-overs and short videos, and fact-check what AI tells you.\n\nLessons are live online in groups of up to 12, twice a week, and every lesson is recorded."
      ),
      level: L("Սկսնակ", "Начальный", "Beginner"),
      requirements: L("Համակարգչի կամ սմարթֆոնի և համացանցի հետ աշխատելու հիմնական հմտություններ։ Ծրագրավորման կամ AI-ի նախնական գիտելիքներ պետք չեն։", "Базовые навыки работы с компьютером или смартфоном и интернетом. Знания программирования или AI не нужны.", "Basic computer or smartphone and internet skills. No programming or AI knowledge needed."),
      outcomes: {
        hy: ["Կազմել հստակ հարցումներ (prompt) և ստանալ որակյալ արդյունք", "AI-ով գրել նամակներ, փաստաթղթեր և ամփոփումներ", "AI-ով աշխատել աղյուսակների և ներկայացումների հետ", "Ստուգել AI-ի տված տեղեկատվությունը և գտնել սխալները", "Ստեղծել պատկերներ, ձայնային ուղեկցում և կարճ վիդեոներ", "Պաշտպանել անձնական տվյալները և պահպանել էթիկական կանոնները"],
        ru: ["Составлять чёткие запросы и получать качественный результат", "Писать с AI письма, документы и резюме текстов", "Работать с AI в таблицах и презентациях", "Проверять информацию, которую даёт AI", "Создавать изображения, озвучку и короткие видео", "Защищать личные данные и соблюдать этические нормы"],
        en: ["Write clear prompts and get quality results", "Draft emails, documents and summaries with AI", "Use AI with spreadsheets and presentations", "Fact-check information from AI", "Create images, voice-overs and short videos", "Protect personal data and use AI ethically"],
      },
      modules: [
        ["Մ-01", 3, L("Ներածություն արհեստական բանականությանը", "Введение в искусственный интеллект", "Introduction to artificial intelligence")],
        ["Մ-02", 6, L("Հարցումների (prompt) կազմման հիմունքներ", "Основы составления запросов (промптов)", "Prompting fundamentals")],
        ["Մ-03", 6, L("AI-ն աշխատանքում և ուսման մեջ", "AI в работе и учёбе", "AI for work and study")],
        ["Մ-04", 3, L("Տեղեկատվության որոնում և ստուգում", "Поиск и проверка информации", "Searching and fact-checking")],
        ["Մ-05", 6, L("Պատկերների, ձայնի և վիդեոյի ստեղծում", "Создание изображений, звука и видео", "Creating images, audio and video")],
        ["Մ-06", 3, L("Անձնական արտադրողականություն", "Личная продуктивность", "Personal productivity")],
        ["Մ-07", 3, L("Անվտանգություն և էթիկա", "Безопасность и этика", "Safety and ethics")],
        ["Մ-08", 6, L("Ավարտական նախագիծ", "Выпускной проект", "Final project")],
      ] as const,
    },
    {
      slug: "ai-for-business", code: "ԱԲՄ-01", order: 4, hours: 36, theoryHours: 12, practiceHours: 24, weeks: 6, lessonsPerWeek: 2, priceMonthly: 47500, priceFull: 95000, priceIndividual: 125000, months: 2, minAge: 18,
      title: L("Արհեստական բանականությունը բիզնեսում և մարքեթինգում", "AI в бизнесе и маркетинге", "AI for Business and Marketing"),
      summary: L("Կոնտենտ, reels, չաթբոտներ և ավտոմատացում AI-ով՝ ձեր բիզնեսի համար, առանց ծրագրավորման։", "Контент, reels, чат-боты и автоматизация с AI — для вашего бизнеса, без программирования.", "Content, reels, chatbots and automation with AI — for your business, no coding needed."),
      description: L(
        "Դասընթացը նախատեսված է անհատ ձեռնարկատերերի, փոքր և միջին բիզնեսի աշխատողների, SMM և մարքեթինգի մասնագետների համար։ Կսովորեք AI-ով կազմել կոնտենտ պլան, գրել գրառումներ և սցենարներ, ստեղծել բրենդային պատկերներ ու կարճ վիդեոներ, կարգավորել չաթբոտ հաճախորդների հարցերի համար և ավտոմատացնել կրկնվող աշխատանքը no-code գործիքներով։\n\nԲոլոր առաջադրանքները կատարվում են ձեր իրական բիզնեսի վրա, ուստի դասընթացի ավարտին ունենում եք օգտագործման պատրաստ նյութեր։ Դասերն անցնում են կենդանի առցանց ձևաչափով՝ շաբաթը 2 անգամ, բոլոր դասերը ձայնագրվում են։",
        "Курс для индивидуальных предпринимателей, сотрудников малого и среднего бизнеса, SMM- и маркетинг-специалистов. Вы научитесь с помощью AI составлять контент-план, писать посты и сценарии, создавать брендовые изображения и короткие видео, настраивать чат-бота для вопросов клиентов и автоматизировать рутину no-code инструментами.\n\nВсе задания выполняются на вашем реальном бизнесе, поэтому к концу курса у вас готовые материалы. Занятия проходят вживую онлайн 2 раза в неделю, все уроки записываются.",
        "For sole entrepreneurs, small and medium business staff, and SMM and marketing specialists. You will learn to build a content plan with AI, write posts and scripts, create on-brand images and short videos, set up a chatbot for customer questions and automate routine work with no-code tools.\n\nEvery assignment is done on your real business, so you finish the course with ready-to-use materials. Lessons are live online twice a week and every lesson is recorded."
      ),
      level: L("Սկսնակ", "Начальный", "Beginner"),
      requirements: L("Համակարգչի և սոցիալական ցանցերի հետ աշխատելու հիմնական հմտություններ։ Ցանկալի է գործող բիզնես կամ բիզնես գաղափար։ Ծրագրավորում պետք չէ։", "Базовые навыки работы с компьютером и соцсетями. Желательно действующий бизнес или бизнес-идея. Программирование не нужно.", "Basic computer and social media skills. An existing business or business idea is recommended. No coding needed."),
      outcomes: {
        hy: ["Գտնել բիզնեսի այն գործընթացները, որտեղ AI-ն կխնայի ժամանակ", "AI-ով կազմել ամսական կոնտենտ պլան", "Գրել գրառումներ, սցենարներ և գովազդային տեքստեր", "Ստեղծել բրենդային պատկերներ և կարճ վիդեոներ", "Կարգավորել չաթբոտ հաճախորդների հարցերի համար", "Ավտոմատացնել կրկնվող աշխատանքը no-code գործիքներով"],
        ru: ["Находить процессы бизнеса, где AI сэкономит время", "Составлять месячный контент-план с AI", "Писать посты, сценарии и рекламные тексты", "Создавать брендовые изображения и короткие видео", "Настраивать чат-бота для вопросов клиентов", "Автоматизировать рутину no-code инструментами"],
        en: ["Spot business processes where AI saves time", "Build a monthly content plan with AI", "Write posts, scripts and ad copy", "Create on-brand images and short videos", "Set up a chatbot for customer questions", "Automate routine work with no-code tools"],
      },
      modules: [
        ["Մ-01", 3, L("AI-ն բիզնեսում՝ հնարավորություններ և սահմանափակումներ", "AI в бизнесе: возможности и ограничения", "AI in business: possibilities and limits")],
        ["Մ-02", 3, L("Հարցումներ բիզնես խնդիրների համար", "Запросы для бизнес-задач", "Prompts for business tasks")],
        ["Մ-03", 3, L("Բրենդ և կոնտենտ ռազմավարություն", "Бренд и контент-стратегия", "Brand and content strategy")],
        ["Մ-04", 3, L("Տեքստային կոնտենտ", "Текстовый контент", "Written content")],
        ["Մ-05", 6, L("Վիզուալ կոնտենտ", "Визуальный контент", "Visual content")],
        ["Մ-06", 6, L("Վիդեո և կարճ վիդեոներ (reels)", "Видео и короткие ролики (reels)", "Video and short-form reels")],
        ["Մ-07", 3, L("Հաճախորդների սպասարկում և չաթբոտներ", "Обслуживание клиентов и чат-боты", "Customer service and chatbots")],
        ["Մ-08", 3, L("Գործընթացների ավտոմատացում", "Автоматизация процессов", "Process automation")],
        ["Մ-09", 3, L("Վերլուծություն և որոշումների կայացում", "Аналитика и принятие решений", "Analytics and decision-making")],
        ["Մ-10", 3, L("Ավարտական նախագիծ", "Выпускной проект", "Final project")],
      ] as const,
    },
    {
      slug: "ai-for-developers", code: "ԱԲԾ-01", order: 5, hours: 72, theoryHours: 22, practiceHours: 50, weeks: 12, lessonsPerWeek: 2, priceMonthly: 70000, priceFull: 210000, priceIndividual: 125000, months: 3, minAge: 16,
      title: L("Արհեստական բանականության կիրառումը վեբ ծրագրավորման մեջ", "AI в веб-разработке", "AI for Web Developers"),
      summary: L("LLM API-ներ, չաթբոտներ (Telegram, WhatsApp), RAG և AI գործակալներ Node.js-ով՝ մինչև հրապարակված AI հավելված։", "LLM API, чат-боты (Telegram, WhatsApp), RAG и AI-агенты на Node.js — до опубликованного AI-приложения.", "LLM APIs, chatbots (Telegram, WhatsApp), RAG and AI agents with Node.js — up to a deployed AI app."),
      description: L(
        "Դասընթացը նախատեսված է JavaScript-ին տիրապետող ծրագրավորողների համար, ովքեր ցանկանում են AI-ով արագացնել իրենց աշխատանքը և ստեղծել AI-ով աշխատող վեբ հավելվածներ։ Կսովորեք աշխատել Cursor-ի, Claude Code-ի և Copilot-ի հետ, միացնել OpenAI և Anthropic API-ները Node.js-ով, ստանալ կառուցվածքային պատասխաններ, մշակել չաթբոտներ կայքի, Telegram-ի և WhatsApp-ի (GREEN-API) համար, կառուցել փաստաթղթերից պատասխանող RAG համակարգ և AI գործակալներ (agents, MCP), ապա անվտանգ հրապարակել հավելվածը։\n\nԱվարտին ներկայացնում եք սեփական AI հավելվածը՝ հրապարակված համացանցում և GitHub-ում։ Դասերն անցնում են կենդանի առցանց ձևաչափով՝ մինչև 10 հոգանոց խմբերով, բոլոր դասերը ձայնագրվում են։",
        "Курс для программистов, владеющих JavaScript, которые хотят ускорить работу с помощью AI и создавать веб-приложения на основе AI. Вы научитесь работать с Cursor, Claude Code и Copilot, подключать API OpenAI и Anthropic на Node.js, получать структурированные ответы, разрабатывать чат-ботов для сайта, Telegram и WhatsApp (GREEN-API), строить RAG-систему, отвечающую по документам, и AI-агентов (agents, MCP), а затем безопасно публиковать приложение.\n\nВ конце вы защищаете собственное AI-приложение, опубликованное в интернете и на GitHub. Занятия проходят вживую онлайн в группах до 10 человек, все уроки записываются.",
        "For developers who know JavaScript and want to speed up their work with AI and build AI-powered web apps. You will learn to work with Cursor, Claude Code and Copilot, connect the OpenAI and Anthropic APIs from Node.js, get structured outputs, build chatbots for the web, Telegram and WhatsApp (GREEN-API), build a RAG system that answers from documents and AI agents (agents, MCP), then deploy the app securely.\n\nYou finish by presenting your own AI app, live on the web and on GitHub. Lessons are live online in groups of up to 10 and every lesson is recorded."
      ),
      level: L("Միջին", "Средний", "Intermediate"),
      requirements: L("JavaScript-ի հիմունքներ (ֆունկցիաներ, զանգվածներ, օբյեկտներ, async/await), Node.js-ի և Git-ի հիմնական գիտելիքներ (օր.՝ ՖՎԾ-01 կամ ԲՎԾ-01 դասընթացի մակարդակով)։", "Основы JavaScript (функции, массивы, объекты, async/await), базовые знания Node.js и Git (например, на уровне курса ФВЦ-01 или БВЦ-01).", "JavaScript basics (functions, arrays, objects, async/await) and basic Node.js and Git (e.g. the level of the Frontend or Backend course)."),
      outcomes: {
        hy: ["Արդյունավետ և անվտանգ ծրագրավորել AI օգնականներով", "Միացնել LLM API-ներ Node.js հավելվածներին", "Ստանալ կառուցվածքային պատասխաններ և օգտագործել գործիքների կանչ (tool calling)", "Մշակել չաթբոտներ կայքի, Telegram-ի և WhatsApp-ի համար", "Կառուցել RAG համակարգ և AI գործակալներ", "Հրապարակել AI հավելվածը՝ անվտանգության և ծախսերի վերահսկմամբ"],
        ru: ["Эффективно и безопасно программировать с AI-ассистентами", "Подключать LLM API к приложениям на Node.js", "Получать структурированные ответы и использовать tool calling", "Разрабатывать чат-ботов для сайта, Telegram и WhatsApp", "Строить RAG-систему и AI-агентов", "Публиковать AI-приложение с контролем безопасности и расходов"],
        en: ["Code effectively and safely with AI assistants", "Connect LLM APIs to Node.js apps", "Get structured outputs and use tool calling", "Build chatbots for the web, Telegram and WhatsApp", "Build a RAG system and AI agents", "Deploy an AI app with security and cost control"],
      },
      modules: [
        ["Մ-01", 3, L("Լեզվական մոդելների աշխատանքի սկզբունքներ", "Как работают языковые модели", "How language models work")],
        ["Մ-02", 6, L("AI-ով ծրագրավորում", "Программирование с AI", "Coding with AI")],
        ["Մ-03", 9, L("LLM API-ների ինտեգրում Node.js-ով", "Интеграция LLM API на Node.js", "Integrating LLM APIs with Node.js")],
        ["Մ-04", 6, L("Կառուցվածքային պատասխաններ և tool calling", "Структурированные ответы и tool calling", "Structured outputs and tool calling")],
        ["Մ-05", 9, L("Չաթբոտների մշակում", "Разработка чат-ботов", "Building chatbots")],
        ["Մ-06", 12, L("Embeddings և RAG համակարգեր", "Embeddings и RAG-системы", "Embeddings and RAG systems")],
        ["Մ-07", 9, L("AI գործակալներ (agents) և ավտոմատացում", "AI-агенты и автоматизация", "AI agents and automation")],
        ["Մ-08", 3, L("Մուլտիմոդալ AI", "Мультимодальный AI", "Multimodal AI")],
        ["Մ-09", 6, L("Հրապարակում, անվտանգություն և ծախսերի կառավարում", "Публикация, безопасность и контроль расходов", "Deployment, security and cost control")],
        ["Մ-10", 9, L("Ավարտական նախագիծ", "Выпускной проект", "Final project")],
      ] as const,
    },
  ];

  for (const { modules, ...c } of aiCourses) {
    const ins = await db.insert(s.courses).values({ ...c, directionId: aiDir.id, certificateUrl: "/images/certificate-sample.webp" }).onConflictDoNothing().returning();
    if (ins.length) {
      await db.insert(s.courseModules).values(modules.map(([code, hours, title], i) => ({ courseId: ins[0].id, code, hours, title, order: i })));
      console.log("✓ course", c.code);
    }
  }
  // Dec 10, 2026 — Python direction and the beginner course ՊԾ-01 (program prepared for the Ministry, not yet endorsed).
  // Same formats as the other programming courses: group, individual and Pro (course + 3 months of mentoring).
  await db.insert(s.directions).values({
    slug: "python", icon: "terminal", order: 2,
    title: L("Python ծրագրավորում", "Программирование на Python", "Python Programming"),
    description: L("Python զրոյից՝ ավտոմատացում, բոտեր, API-ներ և տվյալներ, իրական նախագծերով։", "Python с нуля — автоматизация, боты, API и данные, на реальных проектах.", "Python from scratch — automation, bots, APIs and data, with real projects."),
  }).onConflictDoNothing();
  const [pyDir] = await db.select().from(s.directions).where(eq(s.directions.slug, "python"));
  // the AI direction moves one place down, unless its order was already changed in the admin
  if (aiDir && aiDir.order === 2) await db.update(s.directions).set({ order: 3 }).where(eq(s.directions.id, aiDir.id));
  {
    const [exists] = await db.select({ id: s.courses.id }).from(s.courses).where(eq(s.courses.slug, "python")).limit(1);
    if (!exists && pyDir) {
      // right after the backend course in the "all courses" list; later courses move one place down
      const [be] = await db.select({ order: s.courses.order }).from(s.courses).where(eq(s.courses.slug, "backend-nodejs")).limit(1);
      const [{ max }] = await db.select({ max: sql<number>`coalesce(max(${s.courses.order}), 0)` }).from(s.courses);
      const pyOrder = be ? be.order + 1 : Number(max) + 1;
      if (be) await db.update(s.courses).set({ order: sql`${s.courses.order} + 1` }).where(sql`${s.courses.order} >= ${pyOrder}`);
      const [py] = await db.insert(s.courses).values({
        slug: "python", code: "ՊԾ-01", directionId: pyDir.id, order: pyOrder, featured: true, published: true,
        hours: 96, theoryHours: 29, practiceHours: 67, weeks: 16, lessonsPerWeek: 3, minAge: 16,
        priceMonthly: 50000, priceIndividual: 125000, months: 4,
        proPriceMonthly: 65000, proMonths: 7, proMentorHours: 112,
        title: L("Python ծրագրավորում սկսնակների համար", "Программирование на Python для начинающих", "Python Programming for Beginners"),
        summary: L("Python զրոյից՝ ֆունկցիաներ, ՕԿԾ, ֆայլեր, API-ներ, SQLite, Git և Telegram բոտ՝ մինչև սեփական նախագիծ։", "Python с нуля — функции, ООП, файлы, API, SQLite, Git и Telegram-бот — до собственного проекта.", "Python from zero — functions, OOP, files, APIs, SQLite, Git and a Telegram bot — up to your own project."),
        description: L(
          "Դասընթացը նախատեսված է նրանց համար, ովքեր ցանկանում են ծրագրավորում սկսել զրոյից՝ աշխարհում ամենատարածված լեզուներից մեկով։ Կսովորեք Python-ի հիմունքները, տվյալների կառուցվածքները, ֆունկցիաները և օբյեկտակողմնորոշված ծրագրավորումը, կաշխատեք ֆայլերի, API-ների և SQLite տվյալների բազայի հետ, կգրեք ավտոմատացման սկրիպտներ և Telegram բոտ։ Դասերի 70%-ը գործնական է։\n\nԱվարտին ներկայացնում եք սեփական նախագիծը՝ հրապարակված GitHub-ում։ Դասերն անցնում են կենդանի առցանց ձևաչափով՝ շաբաթը 3 անգամ, մինչև 12 հոգանոց խմբերով, բոլոր դասերը ձայնագրվում են։",
          "Курс для тех, кто хочет начать программировать с нуля на одном из самых популярных языков в мире. Вы освоите основы Python, структуры данных, функции и объектно-ориентированное программирование, поработаете с файлами, API и базой данных SQLite, напишете скрипты автоматизации и Telegram-бота. 70% занятий — практика.\n\nВ конце вы защищаете собственный проект, опубликованный на GitHub. Занятия проходят вживую онлайн 3 раза в неделю в группах до 12 человек, все уроки записываются.",
          "A course for those who want to start programming from scratch with one of the world's most popular languages. You will learn Python basics, data structures, functions and object-oriented programming, work with files, APIs and an SQLite database, and write automation scripts and a Telegram bot. 70% of the lessons are hands-on.\n\nYou finish by presenting your own project on GitHub. Lessons are live online 3 times a week in groups of up to 12, and every lesson is recorded."
        ),
        level: L("Սկսնակ", "Начальный", "Beginner"),
        requirements: L("Համակարգչից օգտվելու հիմնական հմտություններ, համակարգիչ՝ ինտերնետ կապով։ Ծրագրավորման նախնական գիտելիքներ պետք չեն։", "Базовые навыки работы с компьютером, компьютер с интернетом. Знания программирования не нужны.", "Basic computer skills and a computer with internet. No programming knowledge needed."),
        outcomes: LL(
          ["Կազմել ալգորիթմ և գրել ընթեռնելի Python կոդ", "Աշխատել տողերի, ցուցակների, բառարանների և բազմությունների հետ", "Ստեղծել ֆունկցիաներ, մոդուլներ և դասեր (ՕԿԾ)", "Կարդալ և գրել ֆայլեր (CSV, JSON), մշակել սխալները", "Աշխատել API-ների, SQLite-ի և Git/GitHub-ի հետ", "Գրել ավտոմատացման սկրիպտներ և Telegram բոտ", "Ներկայացնել ավարտական նախագիծ"],
          ["Составлять алгоритм и писать читаемый код на Python", "Работать со строками, списками, словарями и множествами", "Создавать функции, модули и классы (ООП)", "Читать и записывать файлы (CSV, JSON), обрабатывать ошибки", "Работать с API, SQLite и Git/GitHub", "Писать скрипты автоматизации и Telegram-бота", "Защитить выпускной проект"],
          ["Design an algorithm and write readable Python code", "Work with strings, lists, dictionaries and sets", "Create functions, modules and classes (OOP)", "Read and write files (CSV, JSON) and handle errors", "Work with APIs, SQLite and Git/GitHub", "Write automation scripts and a Telegram bot", "Present a final project"]),
        proFeatures: LL(
          ["Ավարտական նախագիծ GitHub-ում՝ պորտֆոլիոյի համար", "Աշխատող Telegram բոտ կամ ավտոմատացման գործիք", "Կոդի անհատական վերանայում մենթորի հետ", "Վկայական և ALTA-ի մասնագիտական դիպլոմ"],
          ["Выпускной проект на GitHub для портфолио", "Работающий Telegram-бот или инструмент автоматизации", "Индивидуальный code review с наставником", "Сертификат и профессиональный диплом ALTA"],
          ["A final project on GitHub for your portfolio", "A working Telegram bot or automation tool", "One-to-one code review with a mentor", "A certificate and an ALTA professional diploma"]),
        endorsement: "ՊԾ-01 ծրագիրը ներկայացված է ՀՀ ԿԳՄՍՆ երաշխավորման։",
        certificateUrl: "/images/certificate-sample.webp",
      }).returning();
      const pyModules = [
        ["Մ1", 8, L("Ներածություն Python-ին. միջավայր, փոփոխականներ, տիպեր", "Введение в Python: среда, переменные, типы", "Introduction to Python: setup, variables, types")],
        ["Մ2", 12, L("Օպերատորներ, պայմաններ և ցիկլեր", "Операторы, условия и циклы", "Operators, conditions and loops")],
        ["Մ3", 14, L("Տողեր և տվյալների կառուցվածքներ", "Строки и структуры данных", "Strings and data structures")],
        ["Մ4", 12, L("Ֆունկցիաներ, մոդուլներ, փաթեթներ", "Функции, модули, пакеты", "Functions, modules and packages")],
        ["Մ5", 10, L("Ֆայլեր, JSON/CSV, բացառությունների մշակում", "Файлы, JSON/CSV, обработка исключений", "Files, JSON/CSV and exception handling")],
        ["Մ6", 14, L("Օբյեկտակողմնորոշված ծրագրավորում (ՕԿԾ)", "Объектно-ориентированное программирование (ООП)", "Object-oriented programming (OOP)")],
        ["Մ7", 14, L("Git/GitHub, API, SQLite, ավտոմատացում, բոտեր", "Git/GitHub, API, SQLite, автоматизация, боты", "Git/GitHub, APIs, SQLite, automation, bots")],
        ["Մ8", 12, L("Ավարտական նախագիծ", "Выпускной проект", "Final project")],
      ] as const;
      const pyOutcomes = (MODULE_OUTCOMES as Record<string, { hy: string; en: string }[]>)["ՊԾ-01"] ?? [];
      await db.insert(s.courseModules).values(pyModules.map(([code, hours, title], i) => ({
        courseId: py.id, code, hours, title, order: i, ...(pyOutcomes[i] ? { outcomes: { hy: pyOutcomes[i].hy, en: pyOutcomes[i].en } } : {}),
      })));
      console.log("✓ course ՊԾ-01 (Python)");
    }
  }

  // Keep AI courses identical to the programmes submitted to the Ministry (only values still equal to earlier defaults are changed).
  const AI_OLD: Record<string, { title: string; outcomes: string[] }> = {"ai-for-everyone": {"title": "AI գործիքներ բոլորի համար", "outcomes": ["Կազմել հստակ հարցումներ և ստանալ որակյալ արդյունք", "AI-ով գրել նամակներ, փաստաթղթեր և ամփոփումներ", "AI-ով աշխատել աղյուսակների և ներկայացումների հետ", "Ստուգել AI-ի տված տեղեկատվությունը", "Ստեղծել պատկերներ, ձայն և կարճ վիդեոներ", "Պաշտպանել անձնական տվյալները և պահպանել էթիկական կանոնները"]}, "ai-for-business": {"title": "AI բիզնեսում և մարքեթինգում", "outcomes": ["Գտնել բիզնեսի այն գործընթացները, որտեղ AI-ը կխնայի ժամանակ", "AI-ով կազմել ամսական կոնտենտ պլան", "Գրել գրառումներ, սցենարներ և գովազդային տեքստեր", "Ստեղծել բրենդային պատկերներ և կարճ վիդեոներ", "Կարգավորել չաթբոտ հաճախորդների հարցերի համար", "Ավտոմատացնել կրկնվող աշխատանքը no-code գործիքներով"]}, "ai-for-developers": {"title": "AI-ի կիրառումը վեբ ծրագրավորման մեջ", "outcomes": ["Արդյունավետ և անվտանգ ծրագրավորել AI օգնականներով", "Միացնել LLM API-ներ Node.js հավելվածներին", "Ստանալ կառուցվածքային պատասխաններ և օգտագործել tool calling", "Մշակել չաթբոտներ կայքի, Telegram-ի և WhatsApp-ի համար", "Կառուցել RAG համակարգ և AI գործակալներ", "Հրապարակել AI հավելվածը՝ անվտանգության և ծախսերի վերահսկմամբ"]}};
  const AI_OLD_MODULES: Record<string, string> = { "ai-for-everyone:Մ-03": "AI-ը աշխատանքում և ուսման մեջ", "ai-for-business:Մ-01": "AI-ը բիզնեսում՝ հնարավորություններ և սահմանափակումներ" };
  for (const c of aiCourses) {
    const [row] = await db.select().from(s.courses).where(eq(s.courses.slug, c.slug)).limit(1);
    if (!row) continue;
    const old = AI_OLD[c.slug];
    // Prices: one-time payment equals the sum of monthly payments (no discount). Only earlier defaults are replaced.
    const AI_OLD_PRICES: Record<string, [number, number]> = { "ai-for-everyone": [35000, 65000], "ai-for-business": [50000, 95000], "ai-for-developers": [70000, 195000] };
    const [oldMonthly, oldFull] = AI_OLD_PRICES[c.slug];
    if (row.priceMonthly === oldMonthly && row.priceFull === oldFull) await db.update(s.courses).set({ priceMonthly: c.priceMonthly, priceFull: c.priceFull }).where(eq(s.courses.id, row.id));
    if ((row.title as { hy: string }).hy === old.title) await db.update(s.courses).set({ title: c.title }).where(eq(s.courses.id, row.id));
    if (JSON.stringify((row.outcomes as { hy: string[] }).hy) === JSON.stringify(old.outcomes)) await db.update(s.courses).set({ outcomes: c.outcomes }).where(eq(s.courses.id, row.id));
    const mods = await db.select().from(s.courseModules).where(eq(s.courseModules.courseId, row.id));
    for (const [code, , title] of c.modules) {
      const m = mods.find((x) => x.code === code);
      const legacy = AI_OLD_MODULES[`${c.slug}:${code}`];
      if (m && legacy && (m.title as { hy: string }).hy === legacy) await db.update(s.courseModules).set({ title }).where(eq(s.courseModules.id, m.id));
    }
  }

  // Align existing courses with the programs submitted to the Ministry,
  // touching only values that still equal the original defaults (admin edits are kept).
  for (const c of courses) {
    const [row] = await db.select().from(s.courses).where(eq(s.courses.slug, c.slug)).limit(1);
    if (!row) continue;
    if (c.slug === "frontend" && row.minAge === 14) await db.update(s.courses).set({ minAge: 16 }).where(eq(s.courses.id, row.id));
    const old = (row.outcomes as { hy: string[] }).hy;
    if (old?.includes("Ինտեգրել արտաքին API-ներ, այդ թվում WhatsApp")) await db.update(s.courses).set({ outcomes: c.outcomes }).where(eq(s.courses.id, row.id));
    if ((row.description as { hy: string }).hy?.includes("այդ թվում WhatsApp-ը")) await db.update(s.courses).set({ description: c.description }).where(eq(s.courses.id, row.id));
    if ((row.summary as { hy: string }).hy?.includes("PostgreSQL և ինտեգրացիաներ")) await db.update(s.courses).set({ summary: c.summary }).where(eq(s.courses.id, row.id));
    const mods = await db.select().from(s.courseModules).where(eq(s.courseModules.courseId, row.id));
    for (const [code, , title] of c.modules) {
      const m = mods.find((x) => x.code === code);
      const legacy = LEGACY_TITLES[`${c.slug}:${code}`];
      if (m && legacy && (m.title as { hy: string }).hy === legacy) await db.update(s.courseModules).set({ title }).where(eq(s.courseModules.id, m.id));
    }
  }

  if (!(await db.select().from(s.faqs).limit(1)).length) {
    const faqs = [
      [L("Պե՞տք է արդյոք նախնական գիտելիք", "Нужны ли предварительные знания?", "Do I need prior knowledge?"), L("Ֆրոնթենդ դասընթացի համար՝ ոչ, սկսում ենք զրոյից։ Բեքենդ դասընթացի համար անհրաժեշտ է JavaScript-ի հիմունքների իմացություն։", "Для фронтенд-курса — нет, начинаем с нуля. Для бэкенд-курса нужны основы JavaScript.", "Not for the frontend course — we start from zero. The backend course requires JavaScript basics.")],
      [L("Ինչպե՞ս են անցնում դասերը", "Как проходят занятия?", "How are lessons held?"), L("Կենդանի առցանց դասեր՝ շաբաթը 3 անգամ, մինչև 12 հոգանոց խմբերով։ Բոլոր դասերը ձայնագրվում են, և դուք կարող եք վերադիտել դրանք։", "Живые онлайн-занятия 3 раза в неделю в группах до 12 человек. Все уроки записываются, их можно пересмотреть.", "Live online lessons 3 times a week in groups of up to 12. Every lesson is recorded so you can rewatch it.")],
      [L("Ո՞րն է տարբերությունը խմբակային և անհատական ուսուցման միջև", "Чем отличается групповое обучение от индивидуального?", "What is the difference between group and individual learning?"), L("Խմբակային դասերն անցնում են 6–12 հոգանոց խմբով՝ ֆիքսված դասացուցակով, և դա ամենամատչելի տարբերակն է։ Անհատական ձևաչափում դասավանդողը աշխատում է միայն ձեզ հետ, դասերի ժամերը համաձայնեցնում ենք ձեր գրաֆիկով, իսկ տեմպը հարմարեցվում է ձեր մակարդակին։ Ծրագիրը և վկայականը նույնն են։", "Групповые занятия проходят в группе 6–12 человек по фиксированному расписанию — это самый доступный вариант. В индивидуальном формате преподаватель работает только с вами, время занятий согласуем под ваш график, а темп подстраивается под ваш уровень. Программа и сертификат одинаковые.", "Group lessons run in groups of 6–12 on a fixed schedule — the most affordable option. In the individual format the instructor works only with you, lesson times fit your schedule and the pace adapts to your level. The programme and certificate are the same.")],
      [L("Ի՞նչ վկայական եմ ստանալու", "Какой сертификат я получу?", "What certificate will I get?"), L("Դասընթացն ավարտելուց և ավարտական նախագիծը պաշտպանելուց հետո տրվում է վկայական՝ եզակի համարով, որի իսկությունը կարելի է ստուգել կայքի «Ստուգել վկայականը» բաժնում։", "После окончания курса и защиты проекта выдаётся сертификат с уникальным номером, подлинность которого можно проверить на сайте.", "After completing the course and defending your project you receive a certificate with a unique number that can be verified on this site.")],
      [L("Ինչպե՞ս կարող եմ վճարել", "Как можно оплатить?", "How can I pay?"), L("Ամսական կամ ամբողջ դասընթացի համար միանգամից՝ բանկային քարտով կամ Idram-ով, անմիջապես կայքում։ Միանգամյա վճարման դեպքում գործում է զեղչ։ Ամսական վճարման դեպքում վճարման օրվանից 5 օր առաջ կստանաք հիշեցում էլ. փոստով, իսկ ամբողջ գրաֆիկը երևում է անձնական էջում։", "Помесячно или за весь курс сразу — банковской картой или Idram прямо на сайте. При оплате сразу действует скидка. При помесячной оплате за 5 дней до даты платежа придёт напоминание на e-mail, а весь график виден в личном кабинете.", "Monthly or for the whole course at once — by bank card or Idram right on the site. Paying in full gives a discount. On a monthly plan you get an email reminder 5 days before each payment, and the full schedule is in your account.")],
      [L("Կարո՞ղ եմ բաց թողած դասը լրացնել", "Можно ли наверстать пропущенный урок?", "Can I catch up on a missed lesson?"), L("Այո, բոլոր դասերի ձայնագրությունները հասանելի են ձեր անձնական էջում, իսկ հարցերը կարող եք տալ հաջորդ դասին կամ խմբի չաթում։", "Да, записи всех уроков доступны в личном кабинете, а вопросы можно задать на следующем занятии или в чате группы.", "Yes — recordings of all lessons are in your account, and you can ask questions in the next lesson or the group chat.")],
      [L("Հնարավո՞ր է գումարի վերադարձ", "Возможен ли возврат денег?", "Can I get a refund?"), L("Այո, վերադարձի պայմանները նկարագրված են «Վճարման և վերադարձի կանոններ» էջում։", "Да, условия возврата описаны на странице «Правила оплаты и возврата».", "Yes, the terms are described on the “Payment and refund rules” page.")],
    ] as const;
    await db.insert(s.faqs).values(faqs.map(([question, answer], i) => ({ question, answer, order: i })));
    console.log("✓ faq");
  }

  // Dec 4, 2026 — Pro tracks (course + mentorship), 5% full-payment discount everywhere, AI courses only as Pro (+15 000 ֏/month),
  // and the 10-month Full-stack Pro track (ՖՎԾ-01 + ԲՎԾ-01 + 4 months of mentoring). Runs once; later admin edits are kept.
  {
    const FLAG = "pro_tracks_2026_12_04";
    const [done] = await db.select().from(s.settings).where(eq(s.settings.key, FLAG)).limit(1);
    if (!done) {
      // one-time prices left empty = monthly × months − 5% (see src/lib/pricing.ts)
      await db.update(s.courses).set({ priceFull: null, priceIndividualFull: null });
      const PRO: Record<string, { months: number; mentor: number; only?: boolean; plus?: number; features?: ReturnType<typeof LL> }> = {
        frontend: { months: 7, mentor: 112 },
        "backend-nodejs": { months: 6, mentor: 112 },
        "ai-for-everyone": { months: 2, mentor: 16, only: true, plus: 15000, features: LL(
          ["Ձեր աշխատանքի կամ առօրյայի 2–3 ավտոմատացված առաջադրանք", "Անձնական AI գործիքակազմ և prompt-ների գրադարան", "Ավարտական մինի-նախագիծ մենթորի հետ", "Դասընթացից հետո 1 ամիս աջակցություն"],
          ["2–3 автоматизированные задачи из вашей работы или жизни", "Личный набор AI-инструментов и библиотека промптов", "Выпускной мини-проект с наставником", "1 месяц поддержки после курса"],
          ["2–3 automated tasks from your work or daily life", "Your own AI toolkit and prompt library", "A final mini-project with a mentor", "1 month of support after the course"]) },
        "ai-for-business": { months: 3, mentor: 24, only: true, plus: 15000, features: LL(
          ["Ձեր բիզնեսի համար աշխատող լուծում՝ օրինակ WhatsApp չատ-բոտ", "AI-ով կազմված կոնտենտ պլան և գովազդային տեքստեր", "Հաճախորդների հարցերի ավտոմատ պատասխաններ", "Դասընթացից հետո 1 ամիս աջակցություն"],
          ["Работающее решение для вашего бизнеса — например, чат-бот в WhatsApp", "Контент-план и рекламные тексты, созданные с AI", "Автоответы на вопросы клиентов", "1 месяц поддержки после курса"],
          ["A working solution for your business, e.g. a WhatsApp chatbot", "A content plan and ad copy made with AI", "Automatic answers to customer questions", "1 month of support after the course"]) },
        "ai-for-developers": { months: 4, mentor: 32, only: true, plus: 15000, features: LL(
          ["Գործարկված վեբ հավելված՝ AI ֆունկցիայով (չատ-բոտ, փաստաթղթերով որոնում)", "Նախագիծը GitHub-ում՝ պորտֆոլիոյի համար", "Կոդի անհատական վերանայում մենթորի հետ", "Դասընթացից հետո 1 ամիս աջակցություն"],
          ["Запущенное веб-приложение с AI-функцией (чат-бот, поиск по документам)", "Проект на GitHub для портфолио", "Индивидуальный code review с наставником", "1 месяц поддержки после курса"],
          ["A deployed web app with an AI feature (chatbot, document search)", "The project on GitHub for your portfolio", "One-to-one code review with a mentor", "1 month of support after the course"]) },
      };
      for (const [slug, v] of Object.entries(PRO)) {
        const [row] = await db.select().from(s.courses).where(eq(s.courses.slug, slug)).limit(1);
        if (!row) continue;
        await db.update(s.courses).set({
          proPriceMonthly: v.plus ? row.priceMonthly + v.plus : 65000, proMonths: v.months, proMentorHours: v.mentor,
          proOnly: Boolean(v.only), ...(v.features ? { proFeatures: v.features } : {}), ...(v.only ? { featured: true } : {}),
        }).where(eq(s.courses.id, row.id));
      }
      const [fs] = await db.select({ id: s.courses.id }).from(s.courses).where(eq(s.courses.slug, "full-stack-pro")).limit(1);
      if (!fs) {
        const [fsc] = await db.insert(s.courses).values({
          slug: "full-stack-pro", code: "ՖՍԾ-PRO", directionId: dir.id, order: 0, featured: true, published: true,
          hours: 144, theoryHours: 42, practiceHours: 102, weeks: 43, lessonsPerWeek: 3, minAge: 16,
          priceMonthly: 65000, priceIndividual: 125000, months: 10,
          proPriceMonthly: 65000, proMonths: 10, proMentorHours: 136, proOnly: true,
          title: L("Full-stack ծրագրավորում Pro", "Full-stack разработка Pro", "Full-stack Development Pro"),
          summary: L("10 ամսվա մասնագիտական ուղի՝ ֆրոնթենդ և բեքենդ դասընթացներ, ապա 4 ամիս մենթորություն, ավարտական նախագիծ և պորտֆոլիո։", "10-месячный профессиональный трек: фронтенд и бэкенд, затем 4 месяца наставничества, выпускной проект и портфолио.", "A 10-month professional track: frontend and backend courses, then 4 months of mentoring, a final project and a portfolio."),
          description: L(
            "Ուղին բաղկացած է երկու դասընթացից, որոնք անցնում են իրար հետևից՝ ՖՎԾ-01 «Ֆրոնթենդ վեբ ծրագրավորում» (84 ակադ. ժամ) և ԲՎԾ-01 «Բեքենդ ծրագրավորում Node.js-ով» (60 ակադ. ժամ)։ Դրանից հետո 4 ամիս աշխատում եք մենթորի հետ՝ ստեղծում եք ամբողջական full-stack նախագիծ, կատարում իրական առաջադրանքներ, պատրաստում պորտֆոլիո և անցնում հարցազրույցների պատրաստություն։\n\nՅուրաքանչյուր դասընթացի ավարտին տրվում է առանձին վկայական, իսկ ամբողջ ուղու ավարտին՝ ALTA Academy-ի մասնագիտական դիպլոմ։",
            "Трек состоит из двух курсов, которые идут друг за другом: ՖՎԾ-01 «Фронтенд веб-разработка» (84 ак. часа) и ԲՎԾ-01 «Бэкенд-разработка на Node.js» (60 ак. часов). Затем 4 месяца вы работаете с наставником: делаете полный full-stack проект, выполняете реальные задачи, собираете портфолио и готовитесь к собеседованиям.\n\nПо окончании каждого курса выдаётся отдельный сертификат, а по окончании всего трека — профессиональный диплом ALTA Academy.",
            "The track is two courses taken one after the other: ՖՎԾ-01 Frontend Web Development (84 academic hours) and ԲՎԾ-01 Backend Development with Node.js (60 academic hours). Then you spend 4 months with a mentor: building a complete full-stack project, doing real tasks, putting together a portfolio and preparing for interviews.\n\nEach course ends with its own certificate, and the whole track with an ALTA Academy professional diploma."),
          level: L("Սկսնակների համար", "Для начинающих", "Beginner"),
          outcomes: LL(
            ["Ստեղծել ադապտիվ ինտերֆեյսներ React-ով", "Գրել սերվերային API Node.js-ով և աշխատել տվյալների բազաների հետ", "Հրապարակել ամբողջական full-stack հավելված", "Աշխատել Git-ով թիմում և անցնել կոդի վերանայում", "Ներկայացնել պորտֆոլիո և պատրաստ լինել հարցազրույցների"],
            ["Создавать адаптивные интерфейсы на React", "Писать серверные API на Node.js и работать с базами данных", "Публиковать полноценное full-stack приложение", "Работать с Git в команде и проходить code review", "Представить портфолио и быть готовым к собеседованиям"],
            ["Build responsive interfaces with React", "Write server APIs with Node.js and work with databases", "Deploy a complete full-stack application", "Work with Git in a team and go through code review", "Present a portfolio and be ready for interviews"]),
          proFeatures: LL(
            ["Ամբողջական full-stack նախագիծ՝ հրապարակված և GitHub-ում", "Պորտֆոլիո, CV և հարցազրույցների պատրաստություն", "Երկու դասընթացի վկայականներ և ALTA-ի մասնագիտական դիպլոմ", "Պրակտիկայի հնարավորություն գործընկեր ընկերություններում"],
            ["Полный full-stack проект — опубликованный и на GitHub", "Портфолио, резюме и подготовка к собеседованиям", "Сертификаты двух курсов и профессиональный диплом ALTA", "Возможность стажировки в компаниях-партнёрах"],
            ["A complete full-stack project, deployed and on GitHub", "Portfolio, CV and interview preparation", "Certificates for both courses and an ALTA professional diploma", "Internship opportunities with partner companies"]),
          requirements: L("Նախնական գիտելիք պետք չէ, սկսում ենք զրոյից։", "Предварительные знания не нужны — начинаем с нуля.", "No prior knowledge needed — we start from zero."),
          endorsement: "Ուղին ներառում է ՖՎԾ-01 և ԲՎԾ-01 դասընթացները (ներկայացված են ՀՀ ԿԳՄՍՆ երաշխավորման) և 4 ամիս մենթորություն, որը լրացուցիչ ծառայություն է։",
          certificateUrl: "/images/certificate-sample.webp",
        }).returning();
        await db.insert(s.courseModules).values([
          { courseId: fsc.id, code: "ՖՎԾ-01", hours: 84, title: L("Ֆրոնթենդ վեբ ծրագրավորում", "Фронтенд веб-разработка", "Frontend Web Development"), order: 0 },
          { courseId: fsc.id, code: "ԲՎԾ-01", hours: 60, title: L("Բեքենդ ծրագրավորում Node.js-ով", "Бэкенд-разработка на Node.js", "Backend Development with Node.js"), order: 1 },
        ]);
        await db.update(s.courses).set({ order: sql`${s.courses.order} + 1` }).where(sql`${s.courses.slug} <> 'full-stack-pro'`);
        console.log("✓ course Full-stack Pro");
      }
      const faqCount = (await db.select({ id: s.faqs.id }).from(s.faqs)).length;
      await db.insert(s.faqs).values([
        { order: faqCount, question: L("Ինչո՞ւ է Full-stack Pro ուղին 10 ամիս", "Почему трек Full-stack Pro длится 10 месяцев?", "Why does the Full-stack Pro track take 10 months?"), answer: L(
          "Ուղին բաղկացած է երկու դասընթացից (ֆրոնթենդ և բեքենդ), որոնք միասին տևում են մոտ 6 ամիս, և 4 ամիս մենթորությունից։ Դասընթացները տալիս են գիտելիքը, իսկ մենթորության ընթացքում ստեղծում եք իրական նախագիծ ու պորտֆոլիո, որպեսզի ավարտեք որպես աշխատանքի պատրաստ մասնագետ։",
          "Трек состоит из двух курсов (фронтенд и бэкенд), которые вместе длятся около 6 месяцев, и 4 месяцев наставничества. Курсы дают знания, а за время наставничества вы делаете реальный проект и портфолио, чтобы закончить готовым к работе специалистом.",
          "The track is two courses (frontend and backend) that together take about 6 months, plus 4 months of mentoring. The courses give you the knowledge; during mentoring you build a real project and portfolio, so you finish ready for a job.") },
        { order: faqCount + 1, question: L("Ի՞նչ տարբերություն կա դասընթացի և Pro ուղու միջև", "Чем курс отличается от Pro-трека?", "What is the difference between a course and a Pro track?"), answer: L(
          "Pro ուղին ներառում է նույն դասընթացը և դրան ավելացնում մենթորության ամիսներ՝ անհատական հանդիպումներ, կոդի վերանայում, ավարտական նախագիծ, պորտֆոլիո և հարցազրույցների պատրաստություն։ Դասընթացի համար տրվում է վկայական, իսկ Pro ուղու ավարտին՝ նաև ALTA-ի մասնագիտական դիպլոմ։ Ամբողջ գումարը միանգամից վճարելու դեպքում գործում է 5% զեղչ։",
          "Pro-трек включает тот же курс и добавляет месяцы наставничества: индивидуальные встречи, code review, выпускной проект, портфолио и подготовку к собеседованиям. За курс выдаётся сертификат, а по окончании Pro-трека — ещё и профессиональный диплом ALTA. При оплате всей суммы сразу действует скидка 5%.",
          "A Pro track includes the same course and adds months of mentoring: one-to-one sessions, code review, a final project, a portfolio and interview preparation. The course gives a certificate; finishing the Pro track also gives an ALTA professional diploma. Paying the full amount at once gives a 5% discount.") },
      ]);
      await db.insert(s.settings).values({ key: FLAG, value: { at: new Date().toISOString() } });
      console.log("✓ Pro tracks, 5% full-payment discount, Full-stack Pro");
    }
  }

  const pages = [
    { slug: "contract", title: L("Պայմանագրի նմուշ", "Образец договора", "Sample agreement"), body: CONTRACT_TEMPLATE ?? L(
      "## Կրթական ծառայությունների մատուցման պայմանագիր\n\n**Կատարող՝** ԱՁ Լիաննա Գալստյան, ՀՎՀՀ 58229843։\n\n**Պատվիրատու՝** ունկնդիրը (կամ անչափահասի դեպքում՝ ծնողը/օրինական ներկայացուցիչը)։\n\n### 1. Պայմանագրի առարկան\nԿատարողը մատուցում է առցանց ուսուցում՝ ընտրված դասընթացի ծրագրով, իսկ Պատվիրատուն վճարում է ծառայության դիմաց։\n\n### 2. Կողմերի պարտավորությունները\n- Կատարողն անցկացնում է դասերը դասացուցակին համապատասխան, տրամադրում ուսումնական նյութեր և դասերի ձայնագրություններ։\n- Պատվիրատուն մասնակցում է դասերին, կատարում առաջադրանքները և ժամանակին վճարում։\n\n### 3. Վճարում\nՎճարումը կատարվում է ամսական կամ միանգամից՝ կայքում նշված գներով, պայմանագիրը կնքելու պահին գործող սակագնով։ Կնքված պայմանագրի գինը միակողմանի չի փոփոխվում։\n\n### 4. Ավարտ և վկայական\nԾրագիրն ամբողջությամբ անցնելուց և ավարտական նախագիծը պաշտպանելուց հետո տրվում է վկայական։\n\n### 5. Լուծում\nԿողմերից յուրաքանչյուրը կարող է լուծել պայմանագիրը՝ գրավոր ծանուցելով, «Վճարման և վերադարձի կանոններին» համապատասխան։",
      "## Договор об оказании образовательных услуг\n\n**Исполнитель:** ИП Лианна Галстян, ИНН 58229843.\n\n**Заказчик:** слушатель (для несовершеннолетних — родитель/законный представитель).\n\n### 1. Предмет\nИсполнитель проводит онлайн-обучение по программе выбранного курса, Заказчик оплачивает услугу.\n\n### 2. Обязанности сторон\n- Исполнитель проводит занятия по расписанию, предоставляет материалы и записи уроков.\n- Заказчик посещает занятия, выполняет задания и своевременно оплачивает.\n\n### 3. Оплата\nПомесячно или единовременно по ценам сайта, действующим на момент заключения договора. Цена заключённого договора в одностороннем порядке не меняется.\n\n### 4. Завершение и сертификат\nПосле прохождения программы и защиты выпускного проекта выдаётся сертификат.\n\n### 5. Расторжение\nЛюбая сторона может расторгнуть договор письменным уведомлением согласно «Правилам оплаты и возврата».",
      "## Educational services agreement\n\n**Provider:** IE Lianna Galstyan, TIN 58229843.\n\n**Client:** the learner (or, for minors, a parent/legal guardian).\n\n### 1. Subject\nThe Provider delivers online training under the chosen course programme; the Client pays for the service.\n\n### 2. Obligations\n- The Provider holds lessons on schedule and provides materials and lesson recordings.\n- The Client attends lessons, completes assignments and pays on time.\n\n### 3. Payment\nMonthly or in full at the prices on the site at the time the agreement is signed. The price of a signed agreement is not changed unilaterally.\n\n### 4. Completion and certificate\nA certificate is issued after completing the programme and defending the final project.\n\n### 5. Termination\nEither party may terminate with written notice under the “Payment and refund rules”.") },
    { slug: "refund", title: L("Վճարման և վերադարձի կանոններ", "Правила оплаты и возврата", "Payment and refund rules"), body: L(
      "## Վճարում\n- Վճարումը կատարվում է կայքում՝ բանկային քարտով կամ Idram-ով։\n- Ամսական վճարման դեպքում հաջորդ ամսվա վճարը կատարվում է մինչև ամսվա առաջին դասը։\n- Ամբողջ դասընթացի միանգամյա վճարման դեպքում գործում է զեղչ։\n\n## Վերադարձ\n- Մինչև դասընթացի մեկնարկը՝ վճարված գումարը վերադարձվում է ամբողջությամբ։\n- Առաջին դասից հետո 3 օրվա ընթացքում՝ վերադարձվում է վճարված գումարը՝ հանած անցկացված դասերի արժեքը։\n- Հետագայում՝ վերադարձվում է չանցկացված դասերի արժեքը ընթացիկ վճարված ժամանակահատվածի համար։\n\nՎերադարձի համար գրեք մեզ էլ. փոստով կամ կայքի «Կապ» բաժնից։ Գումարը վերադարձվում է նույն եղանակով՝ 10 աշխատանքային օրվա ընթացքում։",
      "## Оплата\n- Оплата на сайте банковской картой или Idram.\n- При помесячной оплате платёж за следующий месяц вносится до первого занятия месяца.\n- При оплате всего курса сразу действует скидка.\n\n## Возврат\n- До старта курса — полный возврат.\n- В течение 3 дней после первого занятия — возврат за вычетом стоимости проведённых уроков.\n- Далее — возврат стоимости непроведённых уроков текущего оплаченного периода.\n\nДля возврата напишите нам на e-mail или через раздел «Контакты». Деньги возвращаются тем же способом в течение 10 рабочих дней.",
      "## Payment\n- Pay on the site by bank card or Idram.\n- For monthly plans, the next month is paid before its first lesson.\n- Paying for the whole course at once gives a discount.\n\n## Refunds\n- Before the course starts — full refund.\n- Within 3 days after the first lesson — refund minus the cost of lessons held.\n- Afterwards — refund of lessons not yet held in the current paid period.\n\nTo request a refund, email us or use the Contact page. Money is returned by the same method within 10 business days.") },
    { slug: "privacy", title: L("Գաղտնիության քաղաքականություն", "Политика конфиденциальности", "Privacy policy"), body: L(
      "Մենք հավաքում ենք միայն այն տվյալները, որոնք անհրաժեշտ են ուսուցում կազմակերպելու համար՝ անուն, էլ. փոստ, հեռախոս և վճարումների պատմություն։\n\n- Տվյալներն օգտագործվում են միայն ուսուցման, պայմանագրի, վկայականի և ձեզ հետ կապի համար։\n- Քարտի տվյալները մեզ մոտ չեն պահվում. վճարումը մշակվում է բանկի կամ Idram-ի անվտանգ էջում։\n- Տվյալները երրորդ անձանց չեն փոխանցվում, բացառությամբ օրենքով նախատեսված դեպքերի։\n- Կայքն օգտագործում է միայն անհրաժեշտ cookie-ներ՝ մուտքի և լեզվի ընտրության համար։\n\nՁեր տվյալները ջնջելու կամ փոփոխելու համար գրեք մեզ։ Գործում է «Անձնական տվյալների պաշտպանության մասին» ՀՀ օրենքը։",
      "Мы собираем только данные, необходимые для обучения: имя, e-mail, телефон и историю платежей.\n\n- Данные используются только для обучения, договора, сертификата и связи с вами.\n- Данные карт у нас не хранятся: оплата проходит на защищённой странице банка или Idram.\n- Данные не передаются третьим лицам, кроме случаев, предусмотренных законом.\n- Сайт использует только необходимые cookie — для входа и выбора языка.\n\nДля удаления или изменения данных напишите нам. Действует Закон РА «О защите персональных данных».",
      "We collect only the data needed to run your training: name, email, phone and payment history.\n\n- Data is used only for training, your agreement, certificate and contacting you.\n- We never store card data: payments are processed on the bank's or Idram's secure page.\n- Data is not shared with third parties except where required by law.\n- The site uses only essential cookies — for sign-in and language choice.\n\nTo delete or change your data, write to us. The RA Law on Personal Data Protection applies.") },
  ];
  for (const p of pages) await db.insert(s.pages).values(p).onConflictDoNothing();
  // Nov 2026: the agreement became a full template with the learner's data filled in by the site.
  // Replace it only while it is still the old built-in text (no {{placeholders}}), so admin edits are kept.
  const [cp] = await db.select().from(s.pages).where(eq(s.pages.slug, "contract")).limit(1);
  if (cp && !cp.body.hy.includes("{{")) {
    await db.update(s.pages).set({ title: L("Պայմանագրի նմուշ", "Образец договора", "Sample agreement"), body: CONTRACT_TEMPLATE }).where(eq(s.pages.slug, "contract"));
    console.log("✓ contract template");
  }
  // the one-time-payment discount applies only to some courses
  await db.execute(sql`update pages set body = replace(replace(replace(body::text,
    'Ամբողջ դասընթացի միանգամյա վճարման դեպքում գործում է զեղչ։', 'Որոշ դասընթացներում ամբողջ դասընթացի միանգամյա վճարման դեպքում գործում է զեղչ։'),
    'При оплате всего курса сразу действует скидка.', 'Для некоторых курсов при оплате всего курса сразу действует скидка.'),
    'Paying for the whole course at once gives a discount.', 'For some courses, paying for the whole course at once gives a discount.')::jsonb
    where slug = 'refund'`);
  // Nov 22, 2026 — card acquiring (vPOS) requirements: full sale / payment / service delivery / refund / cancellation terms
  // and a card-data section in the privacy policy. Runs once; later edits from the admin are kept.
  {
    const FLAG = "vpos_pages_2026_11_22";
    const [done] = await db.select().from(s.settings).where(eq(s.settings.key, FLAG)).limit(1);
    if (!done) {
      await db.update(s.pages).set({
        title: L("Վաճառքի, վճարման և վերադարձի պայմաններ", "Условия продажи, оплаты и возврата", "Terms of sale, payment and refunds"),
        body: L(
          "## Վաճառողը\n**ԱՁ Լիաննա Գալստյան** (ALTA Academy), ՀՎՀՀ 58229843։ Հասցե՝ ք. Երևան, Արաբկիր, Ադոնցի 7։ Հեռ.՝ +374 41 017066, էլ. փոստ՝ info@altaacademy.am։\n\n## Ինչ ենք վաճառում\nԿրթական ծառայություններ՝ ծրագրավորման և արհեստական բանականության առցանց դասընթացներ (խմբակային և անհատական)։ Յուրաքանչյուր դասընթացի ծրագիրը, տևողությունը և գինը նշված են «Դասընթացներ» բաժնում։ Գները նշված են ՀՀ դրամով (AMD) և ներառում են կիրառելի հարկերը։\n\n## Ինչպես գնել\n1. Ընտրեք դասընթացը և ձևաչափը, լրացրեք գրանցման հայտը։\n2. Հայտի հաստատումից հետո կնքեք պայմանագիրը էլեկտրոնային եղանակով ձեր անձնական էջում։\n3. Վճարեք ամսական կամ ամբողջ դասընթացի համար։\n\n## Վճարում\n- Վճարումը կատարվում է կայքում՝ Visa, Mastercard կամ ArCa բանկային քարտով, բանկի անվտանգ վճարային էջում։\n- Ամսական վճարման դեպքում հաջորդ ամսվա վճարը կատարվում է մինչև այդ ամսվա առաջին դասը։\n- Որոշ դասընթացներում ամբողջ դասընթացի միանգամյա վճարման դեպքում գործում է զեղչ։\n- Հաջող վճարումից հետո անդորրագիրը հասանելի է անձնական էջում և ուղարկվում է էլ. փոստով։\n\n## Ծառայության մատուցում\nԱպրանքի ֆիզիկական առաքում չկա։ Դասերն անցկացվում են առցանց՝ դասացուցակով, որն ուղարկվում է վճարումից հետո։ Մուտքը դասերին, նյութերին և ձայնագրություններին բացվում է անձնական էջում վճարումը ստանալուց անմիջապես հետո։ Ծրագիրն ավարտելուց հետո տրվում է վկայական։\n\n## Պատվերի չեղարկում\n- Մինչև վճարումը հայտը կարող եք չեղարկել ցանկացած պահի՝ գրելով մեզ։\n- Վճարումից հետո մինչև դասընթացի մեկնարկը չեղարկման դեպքում գումարը վերադարձվում է ամբողջությամբ։\n- Եթե դասընթացը կամ խումբը չի մեկնարկում մեր պատճառով, վճարված գումարը վերադարձվում է ամբողջությամբ կամ, ձեր ցանկությամբ, տեղափոխվում է հաջորդ խումբ։\n\n## Վերադարձ\n- Առաջին դասից հետո 3 օրվա ընթացքում՝ վերադարձվում է վճարված գումարը՝ հանած անցկացված դասերի արժեքը։\n- Հետագայում՝ վերադարձվում է չանցկացված դասերի արժեքը ընթացիկ վճարված ժամանակահատվածի համար։\n- Վերադարձի համար գրեք info@altaacademy.am հասցեին կամ կայքի «Կապ» բաժնից՝ նշելով անունը և դասընթացը։\n- Գումարը վերադարձվում է նույն քարտին, որով կատարվել է վճարումը՝ 10 աշխատանքային օրվա ընթացքում։ Բանկային փոխանցման ժամկետը կախված է քարտը թողարկած բանկից։",
          "## Продавец\n**ИП Лианна Галстян** (ALTA Academy), ИНН 58229843. Адрес: г. Ереван, Арабкир, ул. Адонца 7. Тел.: +374 41 017066, e-mail: info@altaacademy.am.\n\n## Что мы продаём\nОбразовательные услуги: онлайн-курсы программирования и искусственного интеллекта (групповые и индивидуальные). Программа, длительность и цена каждого курса указаны в разделе «Курсы». Цены указаны в драмах РА (AMD) и включают применимые налоги.\n\n## Как купить\n1. Выберите курс и формат, заполните заявку.\n2. После одобрения заявки подпишите договор электронно в личном кабинете.\n3. Оплатите помесячно или весь курс сразу.\n\n## Оплата\n- Оплата на сайте картой Visa, Mastercard или ArCa на защищённой платёжной странице банка.\n- При помесячной оплате платёж за следующий месяц вносится до первого занятия этого месяца.\n- Для некоторых курсов при оплате всего курса сразу действует скидка.\n- После успешной оплаты квитанция доступна в личном кабинете и отправляется на e-mail.\n\n## Оказание услуги\nФизической доставки нет. Занятия проходят онлайн по расписанию, которое отправляется после оплаты. Доступ к занятиям, материалам и записям открывается в личном кабинете сразу после поступления оплаты. По окончании программы выдаётся сертификат.\n\n## Отмена заказа\n- До оплаты заявку можно отменить в любой момент, написав нам.\n- При отмене после оплаты, но до старта курса, сумма возвращается полностью.\n- Если курс или группа не стартует по нашей причине, оплата возвращается полностью или, по вашему желанию, переносится на следующую группу.\n\n## Возврат\n- В течение 3 дней после первого занятия — возврат за вычетом стоимости проведённых уроков.\n- Далее — возврат стоимости непроведённых уроков текущего оплаченного периода.\n- Для возврата напишите на info@altaacademy.am или через раздел «Контакты», указав имя и курс.\n- Деньги возвращаются на ту же карту, с которой была оплата, в течение 10 рабочих дней. Срок зачисления зависит от банка-эмитента карты.",
          "## Seller\n**IE Lianna Galstyan** (ALTA Academy), TIN 58229843. Address: 7 Adonts St, Arabkir, Yerevan. Phone: +374 41 017066, e-mail: info@altaacademy.am.\n\n## What we sell\nEducational services: online programming and artificial intelligence courses (group and individual). Each course's programme, duration and price are listed in the Courses section. Prices are in Armenian drams (AMD) and include applicable taxes.\n\n## How to buy\n1. Choose a course and format and submit the application.\n2. Once approved, sign the agreement electronically in your account.\n3. Pay monthly or for the whole course.\n\n## Payment\n- Pay on the site with a Visa, Mastercard or ArCa card on the bank's secure payment page.\n- For monthly plans, each month is paid before its first lesson.\n- For some courses, paying for the whole course at once gives a discount.\n- After a successful payment, the receipt is available in your account and sent by e-mail.\n\n## Service delivery\nThere is no physical delivery. Lessons are held online on a schedule sent after payment. Access to lessons, materials and recordings opens in your account as soon as the payment is received. A certificate is issued on completing the programme.\n\n## Cancelling an order\n- Before payment, you can cancel your application at any time by writing to us.\n- If you cancel after payment but before the course starts, the full amount is refunded.\n- If a course or group does not start for reasons on our side, the payment is refunded in full or, if you prefer, moved to the next group.\n\n## Refunds\n- Within 3 days after the first lesson — refund minus the cost of lessons held.\n- Afterwards — refund of lessons not yet held in the current paid period.\n- To request a refund, write to info@altaacademy.am or use the Contact page, stating your name and course.\n- Money is returned to the card used for payment within 10 business days. The time it takes to appear depends on the card's issuing bank."),
      }).where(eq(s.pages.slug, "refund"));
      await db.update(s.pages).set({
        body: L(
          "Մենք հավաքում ենք միայն այն տվյալները, որոնք անհրաժեշտ են ուսուցում կազմակերպելու համար՝ անուն, էլ. փոստ, հեռախոս և վճարումների պատմություն։\n\n- Տվյալներն օգտագործվում են միայն ուսուցման, պայմանագրի, վկայականի և ձեզ հետ կապի համար։\n- Տվյալները երրորդ անձանց չեն փոխանցվում, բացառությամբ օրենքով նախատեսված դեպքերի։\n- Կայքն օգտագործում է միայն անհրաժեշտ cookie-ներ՝ մուտքի և լեզվի ընտրության համար։\n\n## Քարտապանի տվյալների գաղտնիություն\n- Քարտի տվյալները (համարը, գործողության ժամկետը, CVV/CVC կոդը) մուտքագրվում են միայն բանկի անվտանգ վճարային էջում և **չեն փոխանցվում, չեն մշակվում և չեն պահվում** մեր կայքում։\n- Բանկի վճարային էջը պաշտպանված է SSL/TLS գաղտնագրմամբ և համապատասխանում է PCI DSS ստանդարտին։ Վճարումը հաստատվում է 3-D Secure (Visa Secure, Mastercard Identity Check) համակարգով։\n- Մենք բանկից ստանում ենք միայն վճարման արդյունքը (հաջող/մերժված, գումար, գործարքի համար)։\n- Քարտապանի մասին տեղեկատվությունը երրորդ անձանց չի տրամադրվում, բացառությամբ ՀՀ օրենքով նախատեսված դեպքերի։\n\nՁեր տվյալները ջնջելու կամ փոփոխելու համար գրեք info@altaacademy.am հասցեին։ Գործում է «Անձնական տվյալների պաշտպանության մասին» ՀՀ օրենքը։",
          "Мы собираем только данные, необходимые для обучения: имя, e-mail, телефон и историю платежей.\n\n- Данные используются только для обучения, договора, сертификата и связи с вами.\n- Данные не передаются третьим лицам, кроме случаев, предусмотренных законом.\n- Сайт использует только необходимые cookie — для входа и выбора языка.\n\n## Конфиденциальность данных держателя карты\n- Данные карты (номер, срок действия, код CVV/CVC) вводятся только на защищённой платёжной странице банка и **не передаются, не обрабатываются и не хранятся** на нашем сайте.\n- Платёжная страница банка защищена шифрованием SSL/TLS и соответствует стандарту PCI DSS. Оплата подтверждается по технологии 3-D Secure (Visa Secure, Mastercard Identity Check).\n- От банка мы получаем только результат платежа (успешно/отклонено, сумма, номер операции).\n- Информация о держателе карты не передаётся третьим лицам, кроме случаев, предусмотренных законом РА.\n\nДля удаления или изменения данных напишите на info@altaacademy.am. Действует Закон РА «О защите персональных данных».",
          "We collect only the data needed to run your training: name, email, phone and payment history.\n\n- Data is used only for training, your agreement, certificate and contacting you.\n- Data is not shared with third parties except where required by law.\n- The site uses only essential cookies — for sign-in and language choice.\n\n## Cardholder data privacy\n- Card details (number, expiry date, CVV/CVC code) are entered only on the bank's secure payment page and are **never transmitted to, processed or stored** on our site.\n- The bank's payment page is protected by SSL/TLS encryption and complies with PCI DSS. Payments are confirmed with 3-D Secure (Visa Secure, Mastercard Identity Check).\n- We receive only the payment result from the bank (approved/declined, amount, transaction number).\n- Cardholder information is not shared with third parties except where required by RA law.\n\nTo delete or change your data, write to info@altaacademy.am. The RA Law on Personal Data Protection applies."),
      }).where(eq(s.pages.slug, "privacy"));
      await db.insert(s.settings).values({ key: FLAG, value: { at: new Date().toISOString() } });
      console.log("✓ vPOS terms and card-data privacy added");
    }
  }
  console.log("✓ pages\nDone.");
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
