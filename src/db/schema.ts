import {
  pgTable, text, integer, real, boolean, timestamp, jsonb, pgEnum, serial, index, uniqueIndex, customType,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";

/** Localized text: { hy, ru, en } */
export type L10n = { hy: string; ru: string; en: string };
export type L10nList = { hy: string[]; ru: string[]; en: string[] };

const id = () => text("id").primaryKey().$defaultFn(() => crypto.randomUUID());
const created = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const roleEnum = pgEnum("role", ["STUDENT", "ADMIN"]);
export const appStatusEnum = pgEnum("application_status", ["NEW", "INTERVIEW", "APPROVED", "REJECTED", "PAID", "CANCELLED"]);
export const payStatusEnum = pgEnum("payment_status", ["PENDING", "PAID", "FAILED", "REFUNDED"]);
/** BONUS = part of an instalment covered from the learner's referral balance (a discount, not money received) */
export const payMethodEnum = pgEnum("payment_method", ["CARD", "IDRAM", "CASH", "TEST", "BONUS"]);
export const reviewStatusEnum = pgEnum("review_status", ["PENDING", "APPROVED", "REJECTED"]);
export const groupStatusEnum = pgEnum("group_status", ["OPEN", "FULL", "RUNNING", "FINISHED"]);

export const users = pgTable("users", {
  id: id(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  name: text("name").notNull(),
  phone: text("phone"),
  /** YYYY-MM-DD, given when signing an agreement */
  birthDate: text("birth_date"),
  role: roleEnum("role").notNull().default("STUDENT"),
  locale: text("locale").notNull().default("hy"),
  /** set when an admin blocks the account: no sign-in, no lessons, no reminders */
  blockedAt: timestamp("blocked_at", { withTimezone: true }),
  failedLogins: integer("failed_logins").notNull().default(0),
  loginLockedUntil: timestamp("login_locked_until", { withTimezone: true }),
  /* ── Referral programme ── */
  /** the learner's own invitation code (created once they become a paying learner) */
  referralCode: text("referral_code"),
  /** who invited this person: set once, before their first payment, never changed afterwards */
  referredById: text("referred_by_id"),
  referredAt: timestamp("referred_at", { withTimezone: true }),
  /** fraud signals noticed when the invitation was attached (same device, same network …) */
  referralFlags: jsonb("referral_flags").$type<string[]>().notNull().default([]),
  /** random browser id (httpOnly cookie) and network hash seen at sign-up — only compared, never shown */
  signupDevice: text("signup_device"),
  signupIpHash: text("signup_ip_hash"),
  /** when this account used its free ALTA Agent month (given once) */
  agentTrialAt: timestamp("agent_trial_at", { withTimezone: true }),
  createdAt: created(),
}, (t) => [index("users_referred_by_idx").on(t.referredById), uniqueIndex("users_referral_code_idx").on(t.referralCode)]);

export const tokens = pgTable("tokens", {
  id: id(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  type: text("type").notNull(), // reset
  token: text("token").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: created(),
});

export const directions = pgTable("directions", {
  id: id(),
  slug: text("slug").notNull().unique(),
  title: jsonb("title").$type<L10n>().notNull(),
  description: jsonb("description").$type<L10n>().notNull(),
  icon: text("icon").notNull().default("code"),
  published: boolean("published").notNull().default(true),
  order: integer("sort_order").notNull().default(0),
  createdAt: created(),
});

export const courses = pgTable("courses", {
  id: id(),
  slug: text("slug").notNull().unique(),
  code: text("code").notNull().unique(),
  directionId: text("direction_id").notNull().references(() => directions.id, { onDelete: "restrict" }),
  title: jsonb("title").$type<L10n>().notNull(),
  summary: jsonb("summary").$type<L10n>().notNull(),
  description: jsonb("description").$type<L10n>().notNull(),
  level: jsonb("level").$type<L10n>().notNull(),
  outcomes: jsonb("outcomes").$type<L10nList>().notNull(),
  requirements: jsonb("requirements").$type<L10n>().notNull(),
  hours: integer("hours").notNull(),
  theoryHours: integer("theory_hours").notNull().default(0),
  practiceHours: integer("practice_hours").notNull().default(0),
  weeks: integer("weeks").notNull(),
  lessonsPerWeek: integer("lessons_per_week").notNull().default(3),
  priceMonthly: integer("price_monthly").notNull(),
  priceFull: integer("price_full"),
  priceIndividual: integer("price_individual").notNull().default(125000),
  priceIndividualFull: integer("price_individual_full"),
  months: integer("months").notNull().default(3), // number of monthly instalments
  /** Pro track = the course + mentorship. No monthly Pro price → the course has no Pro track. */
  proPriceMonthly: integer("pro_price_monthly"),
  /** one-time Pro price; empty → monthly × months minus the full-payment discount */
  proPriceFull: integer("pro_price_full"),
  /** number of monthly Pro instalments (course + mentorship months) */
  proMonths: integer("pro_months"),
  /** mentorship hours added on top of the academic hours */
  proMentorHours: integer("pro_mentor_hours"),
  /** "what you will have at the end" list shown on the Pro card */
  proFeatures: jsonb("pro_features").$type<L10nList>(),
  /** offered only as a Pro track (no plain group / individual format) */
  proOnly: boolean("pro_only").notNull().default(false),
  minAge: integer("min_age").notNull().default(16),
  imageUrl: text("image_url"),
  certificateUrl: text("certificate_url"),
  endorsement: text("endorsement"),
  /** Ministry endorsement order printed on certificates: number and date (YYYY-MM-DD) */
  endorsementNo: text("endorsement_no"),
  endorsementDate: text("endorsement_date"),
  published: boolean("published").notNull().default(true),
  featured: boolean("featured").notNull().default(true),
  order: integer("sort_order").notNull().default(0),
  createdAt: created(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const courseModules = pgTable("course_modules", {
  id: id(),
  courseId: text("course_id").notNull().references(() => courses.id, { onDelete: "cascade" }),
  code: text("code").notNull(),
  title: jsonb("title").$type<L10n>().notNull(),
  hours: integer("hours").notNull(),
  /** learning outcomes achieved, shown in the certificate supplement */
  outcomes: jsonb("outcomes").$type<Partial<L10n>>(),
  order: integer("sort_order").notNull().default(0),
});

export const groups = pgTable("groups", {
  id: id(),
  courseId: text("course_id").notNull().references(() => courses.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  startDate: timestamp("start_date", { withTimezone: true }).notNull(),
  schedule: jsonb("schedule").$type<L10n>().notNull(),
  seats: integer("seats").notNull().default(12),
  status: groupStatusEnum("status").notNull().default("OPEN"),
  meetingUrl: text("meeting_url"),
  recordingsUrl: text("recordings_url"),
  createdAt: created(),
});

export const applications = pgTable("applications", {
  id: id(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  courseId: text("course_id").notNull().references(() => courses.id, { onDelete: "restrict" }),
  groupId: text("group_id").references(() => groups.id, { onDelete: "set null" }),
  status: appStatusEnum("status").notNull().default("NEW"),
  plan: text("plan").notNull().default("monthly"),
  format: text("format").notNull().default("group"), // group | individual
  // price locked at enrollment (a signed contract's price never changes)
  monthlyAmount: integer("monthly_amount"),
  fullAmount: integer("full_amount"),
  months: integer("months"),
  startDate: timestamp("start_date", { withTimezone: true }), // individual start (groups use group.startDate)
  meetingUrl: text("meeting_url"), // personal lesson link for individual learners
  reminders: jsonb("reminders").$type<string[]>().notNull().default([]),
  note: text("note"),
  adminNote: text("admin_note"),
  contractNo: text("contract_no").unique(),
  /** electronic signature: when, by which typed name, and the exact text signed (never changes afterwards) */
  contractSignedAt: timestamp("contract_signed_at", { withTimezone: true }),
  contractSnapshot: jsonb("contract_snapshot").$type<import("@/lib/contract-types").ContractSnapshotData>(),
  lessonsDone: integer("lessons_done").notNull().default(0),
  createdAt: created(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (t) => [index("applications_user_idx").on(t.userId)]);

export const payments = pgTable("payments", {
  id: id(),
  orderNo: serial("order_no").notNull().unique(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  applicationId: text("application_id").references(() => applications.id, { onDelete: "set null" }),
  /** ALTA Agent subscription month paid by this payment (null for course payments) */
  agentBotId: text("agent_bot_id"),
  amount: integer("amount").notNull(),
  currency: text("currency").notNull().default("AMD"),
  method: payMethodEnum("method").notNull(),
  status: payStatusEnum("status").notNull().default("PENDING"),
  description: text("description").notNull(),
  providerRef: text("provider_ref"),
  providerData: jsonb("provider_data"),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  createdAt: created(),
}, (t) => [index("payments_user_idx").on(t.userId)]);

/** What the academy told a learner (shown in the account and sent by e-mail). */
export const notifications = pgTable("notifications", {
  id: id(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  body: text("body").notNull(),
  url: text("url"),
  readAt: timestamp("read_at", { withTimezone: true }),
  createdAt: created(),
}, (t) => [index("notifications_user_idx").on(t.userId)]);

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });
/** Rendered PDFs (certificates, registers), kept privately in the database so Chromium renders each version once. */
export const pdfCache = pgTable("pdf_cache", {
  key: text("key").primaryKey(),
  data: bytea("data").notNull(),
  createdAt: created(),
});

export const lessons = pgTable("lessons", {
  id: id(),
  courseId: text("course_id").notNull().references(() => courses.id, { onDelete: "cascade" }),
  groupId: text("group_id").references(() => groups.id, { onDelete: "cascade" }), // null = every learner of the course
  userId: text("user_id").references(() => users.id, { onDelete: "cascade" }), // set = one individual learner
  title: jsonb("title").$type<L10n>().notNull(),
  moduleCode: text("module_code"),
  lessonDate: timestamp("lesson_date", { withTimezone: true }),
  videoUrl: text("video_url"),
  materialsUrl: text("materials_url"),
  published: boolean("published").notNull().default(true),
  order: integer("sort_order").notNull().default(0),
  createdAt: created(),
}, (t) => [index("lessons_course_idx").on(t.courseId)]);

export const reviews = pgTable("reviews", {
  id: id(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  courseId: text("course_id").references(() => courses.id, { onDelete: "set null" }),
  rating: integer("rating").notNull(),
  text: text("text").notNull(),
  locale: text("locale").notNull().default("hy"),
  status: reviewStatusEnum("status").notNull().default("PENDING"),
  reply: text("reply"),
  /** the review in each site language (original + translations) */
  textI18n: jsonb("text_i18n").$type<Partial<L10n>>(),
  replyI18n: jsonb("reply_i18n").$type<Partial<L10n>>(),
  createdAt: created(),
  moderatedAt: timestamp("moderated_at", { withTimezone: true }),
}, (t) => [index("reviews_status_idx").on(t.status)]);

export const certificates = pgTable("certificates", {
  id: id(),
  number: text("number").notNull(),
  userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
  holderName: text("holder_name").notNull(),
  /** name in Latin letters for the English certificate and supplement */
  holderNameEn: text("holder_name_en"),
  projectTopic: text("project_topic"),
  projectTopicEn: text("project_topic_en"),
  projectUrl: text("project_url"),
  attendance: integer("attendance"),
  courseId: text("course_id").notNull().references(() => courses.id, { onDelete: "restrict" }),
  startDate: timestamp("start_date", { withTimezone: true }).notNull(),
  endDate: timestamp("end_date", { withTimezone: true }).notNull(),
  issuedAt: timestamp("issued_at", { withTimezone: true }).notNull().defaultNow(),
  revoked: boolean("revoked").notNull().default(false),
  fileUrl: text("file_url"),
  /** Electronic acknowledgement of receipt: the holder typed their name in their account before opening the documents */
  receivedAt: timestamp("received_at", { withTimezone: true }),
  receivedName: text("received_name"),
  receivedIpHash: text("received_ip_hash"),
  receivedUa: text("received_ua"),
}, (t) => [uniqueIndex("certificates_number_idx").on(t.number)]);

export const posts = pgTable("posts", {
  id: id(),
  slug: text("slug").notNull().unique(),
  title: jsonb("title").$type<L10n>().notNull(),
  excerpt: jsonb("excerpt").$type<L10n>().notNull(),
  body: jsonb("body").$type<L10n>().notNull(),
  coverUrl: text("cover_url"),
  published: boolean("published").notNull().default(false),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  createdAt: created(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const faqs = pgTable("faqs", {
  id: id(),
  question: jsonb("question").$type<L10n>().notNull(),
  answer: jsonb("answer").$type<L10n>().notNull(),
  order: integer("sort_order").notNull().default(0),
  published: boolean("published").notNull().default(true),
});

export const pages = pgTable("pages", {
  id: id(),
  slug: text("slug").notNull().unique(),
  title: jsonb("title").$type<L10n>().notNull(),
  body: jsonb("body").$type<L10n>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
});

export const subscribers = pgTable("subscribers", {
  id: id(),
  email: text("email").notNull().unique(),
  locale: text("locale").notNull().default("hy"),
  createdAt: created(),
});

export const messages = pgTable("messages", {
  id: id(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  phone: text("phone"),
  message: text("message").notNull(),
  locale: text("locale").notNull().default("hy"),
  handled: boolean("handled").notNull().default(false),
  reply: text("reply"),
  repliedAt: timestamp("replied_at", { withTimezone: true }),
  createdAt: created(),
});

/* ---------------- Site chat ---------------- */
/** One conversation with a site visitor. The visitor is recognised by `token` (an httpOnly cookie). */
export const chatThreads = pgTable("chat_threads", {
  id: id(),
  token: text("token").notNull().unique(),
  name: text("name"),
  email: text("email"),
  locale: text("locale").notNull().default("hy"),
  page: text("page"), // the page the chat was started from
  userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
  leadId: text("lead_id"),
  ipHash: text("ip_hash"),
  status: text("status").notNull().default("open"), // open | closed
  adminUnread: integer("admin_unread").notNull().default(0),
  visitorUnread: integer("visitor_unread").notNull().default(0),
  lastMessageAt: timestamp("last_message_at", { withTimezone: true }).notNull().defaultNow(),
  visitorSeenAt: timestamp("visitor_seen_at", { withTimezone: true }).notNull().defaultNow(),
  adminNotifiedAt: timestamp("admin_notified_at", { withTimezone: true }),
  createdAt: created(),
}, (t) => [index("chat_threads_last_idx").on(t.status, t.lastMessageAt), index("chat_threads_ip_idx").on(t.ipHash, t.createdAt)]);

export const chatMessages = pgTable("chat_messages", {
  id: id(),
  threadId: text("thread_id").notNull().references(() => chatThreads.id, { onDelete: "cascade" }),
  sender: text("sender").notNull(), // visitor | admin
  body: text("body").notNull(),
  createdAt: created(),
}, (t) => [index("chat_messages_thread_idx").on(t.threadId, t.createdAt)]);

/* ---------------- CRM ---------------- */
export const leadStageEnum = pgEnum("lead_stage", ["NEW", "CONTACTED", "CONSULTATION", "TRIAL", "NEGOTIATION", "WON", "LOST"]);
export type LeadStage = (typeof leadStageEnum.enumValues)[number];
/** First-touch attribution captured from the URL / referrer */
export type Utm = { source?: string; medium?: string; campaign?: string; content?: string; term?: string; referrer?: string; landing?: string; clid?: string };

export const leads = pgTable("leads", {
  id: id(),
  name: text("name").notNull(),
  phone: text("phone"), // normalized digits, e.g. 37477123456
  email: text("email"),
  telegramChatId: text("telegram_chat_id"),
  telegramUsername: text("telegram_username"),
  instagramId: text("instagram_id"), // Instagram-scoped id (messaging)
  facebookId: text("facebook_id"), // Page-scoped id (Messenger)
  locale: text("locale").notNull().default("hy"),
  stage: leadStageEnum("stage").notNull().default("NEW"),
  source: text("source").notNull().default("other"),
  utm: jsonb("utm").$type<Utm>().notNull().default({}),
  courseId: text("course_id").references(() => courses.id, { onDelete: "set null" }),
  format: text("format"), // group | individual
  userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
  score: integer("score").notNull().default(0),
  tags: jsonb("tags").$type<string[]>().notNull().default([]),
  note: text("note"),
  lostReason: text("lost_reason"),
  nextActionAt: timestamp("next_action_at", { withTimezone: true }),
  nextAction: text("next_action"),
  lastContactAt: timestamp("last_contact_at", { withTimezone: true }), // our last outbound touch
  lastInboundAt: timestamp("last_inbound_at", { withTimezone: true }), // their last message
  firstResponseAt: timestamp("first_response_at", { withTimezone: true }),
  marketingOptIn: boolean("marketing_opt_in").notNull().default(true),
  unsubscribed: boolean("unsubscribed").notNull().default(false),
  sent: jsonb("sent").$type<string[]>().notNull().default([]), // automation steps already sent (idempotency keys)
  stageChangedAt: timestamp("stage_changed_at", { withTimezone: true }).notNull().defaultNow(),
  wonAt: timestamp("won_at", { withTimezone: true }),
  createdAt: created(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (t) => [
  index("leads_stage_idx").on(t.stage), index("leads_phone_idx").on(t.phone), index("leads_email_idx").on(t.email),
  index("leads_user_idx").on(t.userId), index("leads_next_idx").on(t.nextActionAt),
]);

export const leadActivities = pgTable("lead_activities", {
  id: id(),
  leadId: text("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
  /** note | call | message_in | message_out | stage | task | system */
  type: text("type").notNull(),
  channel: text("channel"), // whatsapp | telegram | email | instagram | facebook | site | phone
  body: text("body").notNull().default(""),
  meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: created(),
}, (t) => [index("lead_activities_lead_idx").on(t.leadId, t.createdAt)]);

export const crmTasks = pgTable("crm_tasks", {
  id: id(),
  leadId: text("lead_id").references(() => leads.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
  done: boolean("done").notNull().default(false),
  doneAt: timestamp("done_at", { withTimezone: true }),
  auto: boolean("auto").notNull().default(false),
  createdAt: created(),
}, (t) => [index("crm_tasks_due_idx").on(t.done, t.dueAt)]);

export const crmTemplates = pgTable("crm_templates", {
  id: id(),
  key: text("key").notNull().unique(), // used by automations, e.g. "welcome"
  name: text("name").notNull(),
  subject: jsonb("subject").$type<L10n>().notNull(),
  body: jsonb("body").$type<L10n>().notNull(),
  createdAt: created(),
});

export const crmCampaigns = pgTable("crm_campaigns", {
  id: id(),
  name: text("name").notNull(),
  channel: text("channel").notNull(),
  templateKey: text("template_key"),
  segment: jsonb("segment").$type<Record<string, string>>().notNull().default({}),
  total: integer("total").notNull().default(0),
  sent: integer("sent").notNull().default(0),
  failed: integer("failed").notNull().default(0),
  createdAt: created(),
});

/* ── Electronic journal ───────────────────────────────────────────────
   A class session (one date) of a group, or of one individual learner. */
export const journalSessions = pgTable("journal_sessions", {
  id: id(),
  courseId: text("course_id").notNull().references(() => courses.id, { onDelete: "cascade" }),
  groupId: text("group_id").references(() => groups.id, { onDelete: "cascade" }),
  applicationId: text("application_id").references(() => applications.id, { onDelete: "cascade" }), // individual learner
  date: timestamp("date", { withTimezone: true }).notNull(),
  topic: text("topic").notNull().default(""),
  createdAt: created(),
}, (t) => [index("journal_sessions_group_idx").on(t.groupId), index("journal_sessions_app_idx").on(t.applicationId)]);

/** P present · L late · R watched the recording (counts as attended, contract 7.1) · A absent */
export const attendance = pgTable("attendance", {
  id: id(),
  sessionId: text("session_id").notNull().references(() => journalSessions.id, { onDelete: "cascade" }),
  applicationId: text("application_id").notNull().references(() => applications.id, { onDelete: "cascade" }),
  status: text("status").notNull(),
  note: text("note"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (t) => [uniqueIndex("attendance_session_app_idx").on(t.sessionId, t.applicationId), index("attendance_app_idx").on(t.applicationId)]);

/** Graded work: homework, test, project, final project. */
export const assessments = pgTable("assessments", {
  id: id(),
  courseId: text("course_id").notNull().references(() => courses.id, { onDelete: "cascade" }),
  groupId: text("group_id").references(() => groups.id, { onDelete: "cascade" }),
  applicationId: text("application_id").references(() => applications.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  kind: text("kind").notNull().default("homework"), // homework | test | project | final
  maxScore: integer("max_score").notNull().default(10),
  weight: integer("weight").notNull().default(1),
  date: timestamp("date", { withTimezone: true }),
  createdAt: created(),
}, (t) => [index("assessments_group_idx").on(t.groupId), index("assessments_app_idx").on(t.applicationId)]);

export const grades = pgTable("grades", {
  id: id(),
  assessmentId: text("assessment_id").notNull().references(() => assessments.id, { onDelete: "cascade" }),
  applicationId: text("application_id").notNull().references(() => applications.id, { onDelete: "cascade" }),
  score: real("score").notNull(),
  comment: text("comment"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (t) => [uniqueIndex("grades_assessment_app_idx").on(t.assessmentId, t.applicationId), index("grades_app_idx").on(t.applicationId)]);

/* ── Referral programme ───────────────────────────────────────────────
   A bonus is earned from ONE real payment of an invited learner (a full-course payment is split into monthly parts).
   PENDING → (hold period passed, enough lessons attended, payment not refunded) → AVAILABLE
   HELD = frozen for a manual check (suspicion); CANCELLED = never counted; REVERSED = was available, then the payment was refunded. */
export const bonusStatusEnum = pgEnum("referral_bonus_status", ["PENDING", "HELD", "AVAILABLE", "CANCELLED", "REVERSED"]);
export const referralBonuses = pgTable("referral_bonuses", {
  id: id(),
  referrerId: text("referrer_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  referredId: text("referred_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  paymentId: text("payment_id").notNull().references(() => payments.id, { onDelete: "cascade" }),
  applicationId: text("application_id").references(() => applications.id, { onDelete: "set null" }),
  /** 1 for a monthly payment; 1…N for the monthly parts of a full-course payment */
  part: integer("part").notNull().default(1),
  parts: integer("parts").notNull().default(1),
  amount: integer("amount").notNull(),
  percent: real("percent").notNull(),
  status: bonusStatusEnum("status").notNull().default("PENDING"),
  /** earliest moment it may become available */
  unlockAt: timestamp("unlock_at", { withTimezone: true }).notNull(),
  /** lessons the invited learner must have attended first (0 = no condition) */
  minLessons: integer("min_lessons").notNull().default(0),
  reason: text("reason"),
  availableAt: timestamp("available_at", { withTimezone: true }),
  closedAt: timestamp("closed_at", { withTimezone: true }),
  createdAt: created(),
}, (t) => [
  uniqueIndex("referral_bonus_payment_part_idx").on(t.paymentId, t.part), // one bonus per payment part, whatever happens
  index("referral_bonus_referrer_idx").on(t.referrerId, t.status),
  index("referral_bonus_unlock_idx").on(t.status, t.unlockAt),
]);

/**
 * Money leaving the balance (negative amounts) or a manual correction.
 * APPLY = used to lower an instalment · WITHDRAW = paid out to a bank card · ADJUST = admin correction (±)
 * Status: CODE = waiting for the e-mail code (expires) · PENDING = waiting for the academy · DONE · REJECTED (amount returns to the balance)
 */
export const referralMoves = pgTable("referral_moves", {
  id: id(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  amount: integer("amount").notNull(),
  status: text("status").notNull().default("PENDING"),
  paymentId: text("payment_id").references(() => payments.id, { onDelete: "set null" }),
  /** withdrawal: holder name, last 4 digits (kept), full number encrypted (erased once paid or rejected) */
  cardHolder: text("card_holder"),
  cardLast4: text("card_last4"),
  cardEnc: text("card_enc"),
  codeHash: text("code_hash"),
  codeTries: integer("code_tries").notNull().default(0),
  codeExpiresAt: timestamp("code_expires_at", { withTimezone: true }),
  note: text("note"),
  adminNote: text("admin_note"),
  processedBy: text("processed_by"),
  processedAt: timestamp("processed_at", { withTimezone: true }),
  createdAt: created(),
}, (t) => [index("referral_moves_user_idx").on(t.userId, t.createdAt), index("referral_moves_status_idx").on(t.kind, t.status)]);

/** Who did what with money in the referral programme (never edited or deleted). */
export const auditLog = pgTable("audit_log", {
  id: id(),
  actorId: text("actor_id"),
  action: text("action").notNull(),
  target: text("target"),
  meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: created(),
}, (t) => [index("audit_log_target_idx").on(t.target, t.createdAt)]);

/* ---------------- ALTA Agent (AI assistant for other businesses, monthly subscription) ---------------- */
/** One AI assistant of one business. The owner is a site user; `internal` bots (ALTA's own) never pay. */
export const agentBots = pgTable("agent_bots", {
  id: id(),
  ownerId: text("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  /** public key used by the site widget (never a secret) */
  publicKey: text("public_key").notNull().unique(),
  name: text("name").notNull(),
  businessName: text("business_name").notNull(),
  /** start | business | pro */
  plan: text("plan").notNull().default("business"),
  /** ALTA's own assistant: free forever, no limits */
  internal: boolean("internal").notNull().default(false),
  paused: boolean("paused").notNull().default(false),
  trialEndsAt: timestamp("trial_ends_at", { withTimezone: true }).notNull(),
  paidUntil: timestamp("paid_until", { withTimezone: true }),
  instructions: text("instructions").notNull().default(""),
  knowledge: text("knowledge").notNull().default(""),
  welcome: text("welcome").notNull().default(""),
  color: text("color").notNull().default("#0f2440"),
  /** e-mail that receives new contacts collected by the assistant */
  leadEmail: text("lead_email"),
  /** sites allowed to show the widget (one host per line); empty = any */
  domains: text("domains").notNull().default(""),
  telegramTokenEnc: text("telegram_token_enc"),
  telegramUsername: text("telegram_username"),
  telegramSecret: text("telegram_secret"),
  waPhoneId: text("wa_phone_id"),
  waTokenEnc: text("wa_token_enc"),
  waVerifyToken: text("wa_verify_token"),
  /** AI replies used in the current calendar month (YYYY-MM) */
  usageMonth: text("usage_month").notNull().default(""),
  usageCount: integer("usage_count").notNull().default(0),
  reminders: jsonb("reminders").$type<string[]>().notNull().default([]),
  createdAt: created(),
}, (t) => [index("agent_bots_owner_idx").on(t.ownerId)]);

export const agentConversations = pgTable("agent_conversations", {
  id: id(),
  botId: text("bot_id").notNull().references(() => agentBots.id, { onDelete: "cascade" }),
  /** web | telegram | whatsapp */
  channel: text("channel").notNull(),
  /** visitor token, Telegram chat id or WhatsApp number */
  externalId: text("external_id").notNull(),
  name: text("name"),
  contact: text("contact"),
  /** the business answers itself: the assistant stays silent */
  humanMode: boolean("human_mode").notNull().default(false),
  unread: integer("unread").notNull().default(0),
  lastMessageAt: timestamp("last_message_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: created(),
}, (t) => [uniqueIndex("agent_conv_ext_idx").on(t.botId, t.channel, t.externalId), index("agent_conv_last_idx").on(t.botId, t.lastMessageAt)]);

export const agentMessages = pgTable("agent_messages", {
  id: id(),
  conversationId: text("conversation_id").notNull().references(() => agentConversations.id, { onDelete: "cascade" }),
  /** user | assistant | operator */
  role: text("role").notNull(),
  body: text("body").notNull(),
  createdAt: created(),
}, (t) => [index("agent_messages_conv_idx").on(t.conversationId, t.createdAt)]);

export const referralBonusesRel = relations(referralBonuses, ({ one }) => ({
  referrer: one(users, { fields: [referralBonuses.referrerId], references: [users.id], relationName: "bonusReferrer" }),
  referred: one(users, { fields: [referralBonuses.referredId], references: [users.id], relationName: "bonusReferred" }),
  payment: one(payments, { fields: [referralBonuses.paymentId], references: [payments.id] }),
}));
export const referralMovesRel = relations(referralMoves, ({ one }) => ({
  user: one(users, { fields: [referralMoves.userId], references: [users.id] }),
}));

export const leadsRel = relations(leads, ({ one, many }) => ({
  course: one(courses, { fields: [leads.courseId], references: [courses.id] }),
  user: one(users, { fields: [leads.userId], references: [users.id] }),
  activities: many(leadActivities),
  tasks: many(crmTasks),
}));
export const leadActivitiesRel = relations(leadActivities, ({ one }) => ({
  lead: one(leads, { fields: [leadActivities.leadId], references: [leads.id] }),
}));
export const crmTasksRel = relations(crmTasks, ({ one }) => ({
  lead: one(leads, { fields: [crmTasks.leadId], references: [leads.id] }),
}));

/* relations */
export const directionsRel = relations(directions, ({ many }) => ({ courses: many(courses) }));
export const coursesRel = relations(courses, ({ one, many }) => ({
  direction: one(directions, { fields: [courses.directionId], references: [directions.id] }),
  modules: many(courseModules),
  groups: many(groups),
}));
export const modulesRel = relations(courseModules, ({ one }) => ({
  course: one(courses, { fields: [courseModules.courseId], references: [courses.id] }),
}));
export const groupsRel = relations(groups, ({ one, many }) => ({
  course: one(courses, { fields: [groups.courseId], references: [courses.id] }),
  applications: many(applications),
}));
export const applicationsRel = relations(applications, ({ one, many }) => ({
  user: one(users, { fields: [applications.userId], references: [users.id] }),
  course: one(courses, { fields: [applications.courseId], references: [courses.id] }),
  group: one(groups, { fields: [applications.groupId], references: [groups.id] }),
  payments: many(payments),
}));
export const paymentsRel = relations(payments, ({ one }) => ({
  user: one(users, { fields: [payments.userId], references: [users.id] }),
  application: one(applications, { fields: [payments.applicationId], references: [applications.id] }),
}));
export const lessonsRel = relations(lessons, ({ one }) => ({
  course: one(courses, { fields: [lessons.courseId], references: [courses.id] }),
  group: one(groups, { fields: [lessons.groupId], references: [groups.id] }),
  user: one(users, { fields: [lessons.userId], references: [users.id] }),
}));
export const reviewsRel = relations(reviews, ({ one }) => ({
  user: one(users, { fields: [reviews.userId], references: [users.id] }),
  course: one(courses, { fields: [reviews.courseId], references: [courses.id] }),
}));
export const certificatesRel = relations(certificates, ({ one }) => ({
  user: one(users, { fields: [certificates.userId], references: [users.id] }),
  course: one(courses, { fields: [certificates.courseId], references: [courses.id] }),
}));
export const usersRel = relations(users, ({ many }) => ({
  applications: many(applications),
  payments: many(payments),
  reviews: many(reviews),
  certificates: many(certificates),
}));
export const chatThreadsRel = relations(chatThreads, ({ many }) => ({ messages: many(chatMessages) }));
export const chatMessagesRel = relations(chatMessages, ({ one }) => ({ thread: one(chatThreads, { fields: [chatMessages.threadId], references: [chatThreads.id] }) }));
