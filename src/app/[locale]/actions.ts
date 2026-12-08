"use server";
import { redirect } from "next/navigation";
import { notifyStudent } from "@/lib/notify";
import { canPayOnline } from "@/lib/payments";
import { guessLocale, translateAll } from "@/lib/translate";
import { revalidatePath, revalidateTag } from "next/cache";
import { cookies, headers } from "next/headers";
import { attachReferral, codeIsValid, hashOf } from "@/lib/referral";
import { ageOn } from "@/lib/age";
import { contractTemplate, contractValues, fillContract, nextContractNo } from "@/lib/contract";
import { and, eq, gt, like } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { db, s } from "@/db";
import { checkPassword, createSession, destroySession, getSession, hashPassword } from "@/lib/auth";
import { getDict, fmt, tr, isLocale, locales, type Locale } from "@/lib/i18n";
import { emailSchema, isBot, str, num } from "@/lib/validate";
import { emailHtml, sendMail } from "@/lib/mail";
import { notifyAdminWhatsApp } from "@/lib/whatsapp";
import { getSettings } from "@/lib/settings";
import { billing, priceFor } from "@/lib/billing";
import { normalizeFormat } from "@/lib/pricing";
import { formatLabel } from "@/lib/i18n";
import type { ActionResult } from "@/components/ActionForm";
import { siteUrl } from "@/lib/seo";
import { after } from "next/server";
import { captureLead, readUtm, syncLeadForUser } from "@/lib/crm/automations";

const loc = (fd: FormData) => { const l = str(fd, "locale"); return isLocale(l) ? l : "hy"; };
const safeNext = (n: string, l: string) => (n.startsWith("/") && !n.startsWith("//") ? n : `/${l}/account`);

export async function subscribeAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const l = loc(fd); const t = getDict(l);
  if (isBot(fd)) return { ok: true, message: t.home.subscribed };
  const e = emailSchema.safeParse(str(fd, "email"));
  if (!e.success) return { error: t.auth.errForm };
  await db.insert(s.subscribers).values({ email: e.data, locale: l }).onConflictDoNothing();
  const utm = await readUtm();
  after(() => captureLead({ email: e.data, locale: l, source: "site_subscribe", tags: ["բաժանորդ"], utm, imported: true }, { notify: false, silent: true }));
  return { ok: true, message: t.home.subscribed };
}

export async function contactAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const l = loc(fd); const t = getDict(l);
  if (isBot(fd)) return { ok: true, message: t.contact.sent };
  const e = emailSchema.safeParse(str(fd, "email"));
  const name = str(fd, "name"), message = str(fd, "message");
  if (!e.success || name.length < 2 || message.length < 5 || message.length > 4000) return { error: t.auth.errForm };
  await db.insert(s.messages).values({ name, email: e.data, phone: str(fd, "phone") || null, message, locale: l });
  const st = await getSettings();
  await sendMail(e.data, t.mail.contactAutoSubject, emailHtml(t.mail.contactAutoSubject, [`${name},`, t.mail.contactAutoBody, t.mail.yourMessage, message]));
  await sendMail(st.adminEmail, `Նոր հաղորդագրություն՝ ${name}`, emailHtml("Նոր հաղորդագրություն կայքից", [`${name} · ${e.data} · ${str(fd, "phone")}`, message], { label: "Պատասխանել", url: `${siteUrl()}/admin/messages` }));
  await notifyAdminWhatsApp(`Նոր հաղորդագրություն կայքից՝ ${name} (${e.data}): ${message.slice(0, 300)}`);
  const utm = await readUtm();
  after(() => captureLead({ name, email: e.data, phone: str(fd, "phone") || null, locale: l, source: "site_contact", message, utm }, { notify: false }));
  return { ok: true, message: t.contact.sent };
}

export async function registerAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const l = loc(fd); const t = getDict(l);
  if (isBot(fd)) return { error: t.auth.errForm };
  const e = emailSchema.safeParse(str(fd, "email"));
  const name = str(fd, "name"), password = String(fd.get("password") ?? ""), phone = str(fd, "phone");
  if (!e.success || name.length < 2 || password.length < 8 || password.length > 200) return { error: t.auth.errForm };
  const [exists] = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.email, e.data)).limit(1);
  if (exists) return { error: t.auth.errExists };
  const ck = await cookies();
  // invitation code typed in the form, or remembered from the invitation link
  const invite = str(fd, "invite") || ck.get("lg_invite")?.value || "";
  if (str(fd, "invite") && !(await codeIsValid(invite))) return { error: t.referral.err.invalid };
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "";
  const device = ck.get("lg_dev")?.value?.slice(0, 64) || null;
  const ipHash = ip ? hashOf(`ip|${ip}`) : null;
  const [u] = await db.insert(s.users).values({ email: e.data, name, phone: phone || null, passwordHash: await hashPassword(password), locale: l, signupDevice: device, signupIpHash: ipHash }).returning();
  if (invite) {
    const r = await attachReferral(u.id, invite, { device, ipHash });
    if ("ok" in r) ck.delete("lg_invite");
  }
  await createSession(u);
  await sendMail(u.email, t.mail.welcomeSubject, emailHtml(t.mail.welcomeSubject, [`${name},`, t.mail.welcomeBody], { label: t.mail.openAccount, url: `${siteUrl()}/${l}/account` }));
  const utm = await readUtm();
  after(() => captureLead({ userId: u.id, name, email: u.email, phone: phone || null, locale: l, source: "site_register", utm }));
  redirect(safeNext(str(fd, "next"), l));
}

export async function loginAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const l = loc(fd); const t = getDict(l);
  const e = emailSchema.safeParse(str(fd, "email"));
  const password = String(fd.get("password") ?? "");
  if (!e.success || !password) return { error: t.auth.errInvalid };
  const [u] = await db.select().from(s.users).where(eq(s.users.email, e.data)).limit(1);
  // Brute-force protection: after 5 wrong passwords the account is locked for 15 minutes.
  if (u?.loginLockedUntil && u.loginLockedUntil > new Date()) {
    const min = Math.max(1, Math.ceil((u.loginLockedUntil.getTime() - Date.now()) / 60_000));
    return { error: fmt(t.auth.errLocked, { min }) };
  }
  if (!u || !(await checkPassword(password, u.passwordHash))) {
    if (u) {
      const n = (u.failedLogins ?? 0) + 1;
      await db.update(s.users).set(n >= 5 ? { failedLogins: 0, loginLockedUntil: new Date(Date.now() + 15 * 60_000) } : { failedLogins: n }).where(eq(s.users.id, u.id));
    }
    await new Promise((r) => setTimeout(r, 400));
    return { error: t.auth.errInvalid };
  }
  if (u.failedLogins || u.loginLockedUntil) await db.update(s.users).set({ failedLogins: 0, loginLockedUntil: null }).where(eq(s.users.id, u.id));
  if (u.blockedAt) return { error: t.auth.errBlocked };
  await createSession(u);
  const next = str(fd, "next");
  redirect(next ? safeNext(next, l) : u.role === "ADMIN" ? "/admin" : `/${l}/account`);
}

export async function logoutAction(fd: FormData) {
  await destroySession();
  redirect(`/${loc(fd)}`);
}

export async function forgotAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const l = loc(fd); const t = getDict(l);
  const e = emailSchema.safeParse(str(fd, "email"));
  if (e.success) {
    const [u] = await db.select().from(s.users).where(eq(s.users.email, e.data)).limit(1);
    // at most one reset email every 2 minutes per account (stops mailbox flooding)
    const recent = u ? await db.select({ id: s.tokens.id }).from(s.tokens).where(and(eq(s.tokens.userId, u.id), eq(s.tokens.type, "reset"), gt(s.tokens.expiresAt, new Date(Date.now() + 3600_000 - 120_000)))).limit(1) : [];
    if (u && !recent.length) {
      const token = randomBytes(32).toString("hex");
      await db.insert(s.tokens).values({ userId: u.id, type: "reset", token, expiresAt: new Date(Date.now() + 3600_000) });
      await sendMail(u.email, t.mail.resetSubject, emailHtml(t.mail.resetSubject, [t.mail.resetBody], { label: t.mail.resetBtn, url: `${siteUrl()}/${l}/reset?token=${token}` }));
    }
  }
  return { ok: true, message: t.auth.linkSent };
}

export async function resetAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const l = loc(fd); const t = getDict(l);
  const token = str(fd, "token"), password = String(fd.get("password") ?? "");
  if (password.length < 8) return { error: t.auth.errForm };
  const [tk] = await db.select().from(s.tokens).where(and(eq(s.tokens.token, token), eq(s.tokens.type, "reset"), gt(s.tokens.expiresAt, new Date()))).limit(1);
  if (!tk) return { error: t.auth.errToken };
  await db.update(s.users).set({ passwordHash: await hashPassword(password), failedLogins: 0, loginLockedUntil: null }).where(eq(s.users.id, tk.userId));
  await db.delete(s.tokens).where(eq(s.tokens.userId, tk.userId));
  return { ok: true, message: t.auth.resetDone };
}

export async function reviewAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const l = loc(fd); const t = getDict(l);
  const sess = await getSession();
  if (!sess) return { error: t.auth.loginTitle };
  const rating = Math.round(num(fd, "rating", 5));
  const text = str(fd, "text");
  if (rating < 1 || rating > 5 || text.length < 10 || text.length > 2000) return { error: t.auth.errForm };
  const courseId = str(fd, "courseId") || null;
  const textI18n = await translateAll(text, l);
  await db.insert(s.reviews).values({ userId: sess.uid, courseId, rating, text, locale: guessLocale(text, l), textI18n });
  const st = await getSettings();
  await sendMail(st.adminEmail, "Նոր կարծիք՝ սպասում է հաստատման", emailHtml("Նոր կարծիք", [`${sess.name} · ${rating}/5`, text], { label: "Մոդերացիա", url: `${siteUrl()}/admin/reviews` }));
  revalidateTag("reviews");
  return { ok: true, message: t.account.reviewSent };
}

export async function profileAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const l = loc(fd); const t = getDict(l);
  const sess = await getSession();
  if (!sess) return { error: t.auth.loginTitle };
  const name = str(fd, "name"), phone = str(fd, "phone"), pw = String(fd.get("password") ?? "");
  if (name.length < 2) return { error: t.auth.errForm };
  const patch: Partial<typeof s.users.$inferInsert> = { name, phone: phone || null, locale: l };
  if (pw) { if (pw.length < 8) return { error: t.auth.errForm }; patch.passwordHash = await hashPassword(pw); }
  await db.update(s.users).set(patch).where(eq(s.users.id, sess.uid));
  return { ok: true, message: t.account.saved };
}

/** Step 1 of changing the login email: verify password, email a confirmation link to the new address. */
export async function emailChangeAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const l = loc(fd); const t = getDict(l);
  const sess = await getSession();
  if (!sess) return { error: t.auth.loginTitle };
  const parsed = emailSchema.safeParse(fd.get("email"));
  if (!parsed.success) return { error: t.auth.errForm };
  const newEmail = parsed.data;
  const [u] = await db.select().from(s.users).where(eq(s.users.id, sess.uid)).limit(1);
  if (!u) return { error: t.common.error };
  if (!(await checkPassword(String(fd.get("currentPassword") ?? ""), u.passwordHash))) return { error: t.account.wrongPassword };
  if (newEmail === u.email) return { error: t.account.sameEmail };
  const [taken] = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.email, newEmail)).limit(1);
  if (taken) return { error: t.auth.errExists };
  await db.delete(s.tokens).where(and(eq(s.tokens.userId, u.id), like(s.tokens.type, "email:%")));
  const token = randomBytes(32).toString("hex");
  await db.insert(s.tokens).values({ userId: u.id, type: `email:${newEmail}`, token, expiresAt: new Date(Date.now() + 24 * 3600_000) });
  await sendMail(newEmail, t.mail.emailChangeSubject, emailHtml(t.mail.emailChangeSubject, [fmt(t.mail.emailChangeBody, { email: newEmail })], { label: t.mail.emailChangeBtn, url: `${siteUrl()}/${l}/confirm-email?token=${token}` }));
  await sendMail(u.email, t.mail.emailChangeNoticeSubject, emailHtml(t.mail.emailChangeNoticeSubject, [fmt(t.mail.emailChangeNoticeBody, { email: newEmail })]));
  return { ok: true, message: fmt(t.account.emailChangeSent, { email: newEmail }) };
}

/** Step 2: the owner of the new address confirms the change. */
export async function confirmEmailAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const l = loc(fd); const t = getDict(l);
  const token = str(fd, "token");
  const [tk] = token ? await db.select().from(s.tokens).where(and(eq(s.tokens.token, token), like(s.tokens.type, "email:%"), gt(s.tokens.expiresAt, new Date()))).limit(1) : [];
  if (!tk) return { error: t.account.emailLinkInvalid };
  const newEmail = tk.type.slice("email:".length);
  const [taken] = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.email, newEmail)).limit(1);
  if (taken && taken.id !== tk.userId) return { error: t.auth.errExists };
  await db.update(s.users).set({ email: newEmail }).where(eq(s.users.id, tk.userId));
  await db.delete(s.tokens).where(and(eq(s.tokens.userId, tk.userId), like(s.tokens.type, "email:%")));
  return { ok: true, message: fmt(t.account.emailChanged, { email: newEmail }) };
}

/** Creates an application (and optionally starts a payment). */
export async function enrollAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const l = loc(fd); const t = getDict(l);
  const sess = await getSession();
  if (!sess) redirect(`/${l}/login?next=/${l}/enroll/${str(fd, "slug")}`);
  const [course] = await db.select().from(s.courses).where(and(eq(s.courses.id, str(fd, "courseId")), eq(s.courses.published, true))).limit(1);
  if (!course) return { error: t.common.error };
  const format = normalizeFormat(course, str(fd, "format"));
  const price = priceFor(course, format);
  const plan = str(fd, "plan") === "full" && price.full ? "full" : "monthly";
  const groupId = format !== "individual" ? str(fd, "groupId") || null : null; // Pro learners study in a group too
  const locked = { format, plan, monthlyAmount: price.monthly, fullAmount: price.full, months: price.months };
  const phone = str(fd, "phone"), name = str(fd, "name");
  if (name.length >= 2) await db.update(s.users).set({ name, phone: phone || null }).where(eq(s.users.id, sess.uid));

  let [app] = await db.select().from(s.applications)
    .where(and(eq(s.applications.userId, sess.uid), eq(s.applications.courseId, course.id))).limit(1);
  if (!app || ["REJECTED", "CANCELLED"].includes(app.status)) {
    [app] = await db.insert(s.applications).values({ userId: sess.uid, courseId: course.id, groupId, ...locked, note: str(fd, "note") || null }).returning();
    const [u] = await db.select().from(s.users).where(eq(s.users.id, sess.uid)).limit(1);
    const st = await getSettings();
    const title = tr(course.title, l);
    await notifyStudent(u, t.mail.appSubject, [fmt(t.mail.appBody, { course: title })], { label: t.mail.openAccount, url: `${siteUrl()}/${l}/account` });
    await sendMail(st.adminEmail, `Նոր հայտ՝ ${course.code}`, emailHtml("Նոր հայտ", [`${u.name} · ${u.email} · ${u.phone ?? ""}`, `${course.code} · ${tr(course.title, "hy")} · ${format === "individual" ? "ԱՆՀԱՏԱԿԱՆ" : format === "pro" ? "PRO (մենթորությամբ)" : "խմբակային"} · ${plan === "full" ? "ամբողջությամբ" : "ամսական"}`], { label: "Բացել հայտերը", url: `${siteUrl()}/admin/applications` }));
    await notifyAdminWhatsApp(`Նոր հայտ՝ ${course.code} · ${u.name} · ${u.phone ?? u.email}`);
    const utm = await readUtm();
    after(() => captureLead({ userId: u.id, name: u.name, email: u.email, phone: u.phone, locale: l, source: "site_enroll", courseId: course.id, format, message: str(fd, "note") || null, utm }, { notify: false }).then(() => syncLeadForUser(u.id)));
  } else if (str(fd, "method") === "none") {
    return { error: fmt(t.enroll.alreadyBody, { course: tr(course.title, l) }) }; // already applied: no second application
  } else if (!app.contractNo) {
    // not paid yet: the learner may still change format, plan or group at today's prices
    [app] = await db.update(s.applications).set({ groupId: format !== "individual" ? groupId ?? app.groupId : null, ...locked }).where(eq(s.applications.id, app.id)).returning();
  }

  const method = str(fd, "method");
  if (method === "none") redirect(`/${l}/account?applied=1`); // the account shows the next step and the "application received" notice
  // the learner reads and signs the agreement before paying (older applications that already have a number may pay)
  if (!app.contractSignedAt && !app.contractNo) redirect(`/${l}/account/contract/${app.id}?method=${method === "idram" ? "idram" : "card"}`);
  const st = await getSettings();
  const pays = await db.select().from(s.payments).where(eq(s.payments.applicationId, app.id));
  const b = billing(app, course, null, pays, st.payments);
  if (!b.next) redirect(`/${l}/account`);
  const m = method === "idram" ? "IDRAM" : "CARD";
  const fmtName = formatLabel(t, app.format);
  const [pay] = await db.insert(s.payments).values({
    userId: sess.uid, applicationId: app.id, amount: b.next.amount, method: m,
    description: `${course.code} · ${tr(course.title, l)} · ${fmtName} · ${b.plan === "full" ? t.enroll.full : fmt(t.billing.instalment, { i: b.next.index + 1, n: b.months })}`,
  }).returning();
  redirect(`/${l}/pay/${pay.id}`);
}

/** Starts a payment for the next instalment of an application (amount = price locked in the contract). */
export async function payNextAction(fd: FormData) {
  const l = loc(fd);
  const sess = await getSession();
  if (!sess) redirect(`/${l}/login`);
  const app = await db.query.applications.findFirst({ where: and(eq(s.applications.id, str(fd, "applicationId")), eq(s.applications.userId, sess.uid)), with: { course: true, group: true, payments: true } });
  if (!app) redirect(`/${l}/account`);
  if (!app.contractSignedAt && !app.contractNo) redirect(`/${l}/account/contract/${app.id}?method=${str(fd, "method") === "idram" ? "idram" : "card"}`);
  // no online payment connected yet: the account explains how to pay in cash or by transfer
  if (!(await canPayOnline(str(fd, "method"), sess.role))) redirect(`/${l}/account?pay=offline`);
  const st = await getSettings();
  const b = billing(app, app.course, app.group?.startDate, app.payments, st.payments);
  if (!b.next) redirect(`/${l}/account`);
  const t = getDict(l);
  const fmtName = formatLabel(t, app.format);
  const [pay] = await db.insert(s.payments).values({
    userId: sess.uid, applicationId: app.id, amount: b.next.amount, method: str(fd, "method") === "idram" ? "IDRAM" : "CARD",
    description: `${app.course.code} · ${tr(app.course.title, l)} · ${fmtName} · ${b.plan === "full" ? t.enroll.full : fmt(t.billing.instalment, { i: b.next.index + 1, n: b.months })}`,
  }).returning();
  redirect(`/${l}/pay/${pay.id}`);
}

/** Electronic signature of the agreement: saves the exact text in all three languages, then goes on to payment. */
export async function signContractAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const l = loc(fd); const t = getDict(l); const c = t.contract as Record<string, string>;
  const sess = await getSession();
  if (!sess) redirect(`/${l}/login`);
  const app = await db.query.applications.findFirst({ where: and(eq(s.applications.id, str(fd, "id")), eq(s.applications.userId, sess.uid)), with: { course: true, group: true, user: true, payments: true } });
  if (!app) return { error: t.common.error };
  const method = str(fd, "method");
  if (!app.contractSnapshot) {
    if (fd.get("agree") !== "1") return { error: c.errAgree };
    const signature = str(fd, "signature").replace(/\s+/g, " ").trim();
    if (signature.length < 3) return { error: c.errName };
    const birthDate = str(fd, "birthDate");
    const age = ageOn(birthDate);
    if (age === null || age < 3 || age > 100) return { error: c.errBirth };
    let guardian: { name: string; relation: "parent" | "guardian"; phone: string; email: string | null } | null = null;
    if (age < 18) {
      const relation = str(fd, "guardianRelation") === "guardian" ? "guardian" : "parent";
      const phone = str(fd, "guardianPhone").replace(/[^\d+]/g, "");
      if (phone.replace(/\D/g, "").length < 8 || !["parent", "guardian"].includes(str(fd, "guardianRelation"))) return { error: c.errGuardian };
      if (signature.toLowerCase() === app.user.name.trim().toLowerCase()) return { error: c.errGuardianSelf };
      const em = emailSchema.safeParse(str(fd, "guardianEmail"));
      guardian = { name: signature, relation, phone, email: str(fd, "guardianEmail") && em.success ? em.data : null };
    }
    await db.update(s.users).set({ birthDate }).where(eq(s.users.id, app.user.id));
    const tpl = await contractTemplate();
    const body = Object.fromEntries(locales.map((x) => [x, fillContract(tpl[x], contractValues(app, app.course, app.group?.startDate, x), x)])) as Record<Locale, string>;
    const h = await headers();
    const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || null;
    const now = new Date();
    const no = app.contractNo ?? await nextContractNo();
    await db.update(s.applications).set({
      contractNo: no, contractSignedAt: now,
      contractSnapshot: { v: 1, no, signedAt: now.toISOString(), signedName: signature, signedLocale: l, ip, client: { name: app.user.name, email: app.user.email, phone: app.user.phone }, birthDate, guardian, body: body as { hy: string; ru: string; en: string } },
    }).where(eq(s.applications.id, app.id));
    const site = siteUrl();
    if (guardian?.email) await sendMail(guardian.email, c.mailSubject, emailHtml(c.mailSubject, [`${guardian.name},`, fmt(c.mailBody, { no, course: `${app.course.code} · ${tr(app.course.title, l)}` })], { label: t.account.view, url: `${siteUrl()}/${l}/account/contract/${app.id}` }));
    await notifyStudent(app.user, c.mailSubject, [fmt(c.mailBody, { no, course: `${app.course.code} · ${tr(app.course.title, l)}` })], { label: t.account.view, url: `${site}/${l}/account/contract/${app.id}` });
    // tell the academy: a signed contract usually means the application can be approved
    const st = await getSettings();
    const adminTo = st.adminEmail || st.contacts.email;
    if (adminTo) await sendMail(adminTo, `Պայմանագիր կնքվեց՝ ${no} · ${app.user.name}`, emailHtml("Ունկնդիրը կնքել է պայմանագիրը", [
      `${app.user.name} (${app.user.email}) կնքեց ${no} պայմանագիրը՝ ${app.course.code} · ${tr(app.course.title, "hy")}։`,
      ...(guardian ? [`Ներկայացուցիչ՝ ${guardian.name}, ${guardian.phone}`] : []),
      "Եթե ամեն ինչ կարգին է, հայտը կարող եք տեղափոխել «Հաստատված» կարգավիճակի։",
    ], { label: "Բացել հայտերը", url: `${site}/admin/applications` }));
    revalidatePath(`/${l}/account`);
  }
  if ((method === "card" || method === "idram") && !(await canPayOnline(method, sess.role))) redirect(`/${l}/account?pay=offline`);
  if (method === "card" || method === "idram") {
    const st = await getSettings();
    const b = billing(app, app.course, app.group?.startDate, app.payments, st.payments);
    if (b.next) {
      const fmtName = formatLabel(t, app.format);
      const [pay] = await db.insert(s.payments).values({
        userId: sess.uid, applicationId: app.id, amount: b.next.amount, method: method === "idram" ? "IDRAM" : "CARD",
        description: `${app.course.code} · ${tr(app.course.title, l)} · ${fmtName} · ${b.plan === "full" ? t.enroll.full : fmt(t.billing.instalment, { i: b.next.index + 1, n: b.months })}`,
      }).returning();
      redirect(`/${l}/pay/${pay.id}`);
    }
  }
  // signed without paying: the account shows the payment as the next step
  redirect(`/${l}/account?signed=1`);
}
