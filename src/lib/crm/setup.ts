import "server-only";
import { createHmac } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, s } from "@/db";
import { siteUrl } from "@/lib/seo";

/**
 * Webhook secrets. If the env variable is not set, a stable secret is derived from AUTH_SECRET,
 * so the CRM works without any manual configuration (the values are shown to the admin in CRM settings).
 */
export function crmSecret(name: "TELEGRAM_WEBHOOK_SECRET" | "META_VERIFY_TOKEN" | "CRM_API_KEY") {
  const v = process.env[name];
  if (v) return v;
  const base = process.env.AUTH_SECRET;
  if (!base) return "";
  return createHmac("sha256", base).update(`crm:${name}`).digest("hex").slice(0, 40);
}

type State = { imported?: string; resetAt?: string; telegram?: string; telegramUsername?: string };

export async function getCrmState(): Promise<State> {
  const [row] = await db.select().from(s.settings).where(eq(s.settings.key, "crm_state")).limit(1).catch(() => []);
  return (row?.value as State) ?? {};
}
export async function saveState(patch: State) {
  const v = { ...(await getCrmState()), ...patch };
  await db.insert(s.settings).values({ key: "crm_state", value: v }).onConflictDoUpdate({ target: s.settings.key, set: { value: v } });
  return v;
}

/**
 * Points the Telegram bot at this site. Idempotent.
 */
export async function ensureWebhooks(force = false) {
  const out: State = {};
  const site = siteUrl();

  const bot = process.env.TELEGRAM_BOT_TOKEN;
  if (bot && site.startsWith("https://")) {
    try {
      const api = `https://api.telegram.org/bot${bot}`;
      const me = (await fetch(`${api}/getMe`, { signal: AbortSignal.timeout(8000) }).then((r) => r.json())) as { result?: { username?: string } };
      if (me.result?.username) out.telegramUsername = me.result.username;
      const r = await fetch(`${api}/setWebhook`, {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(8000),
        body: JSON.stringify({ url: `${site}/api/crm/telegram`, secret_token: crmSecret("TELEGRAM_WEBHOOK_SECRET"), allowed_updates: ["message"] }),
      });
      out.telegram = r.ok ? "ok" : `error:${r.status}`;
    } catch (e) { out.telegram = `error:${(e as Error).message}`; }
  }
  return saveState(out);
}

/** First visit of the CRM: import the site's existing people (silently) and connect webhooks. */
export async function ensureCrmReady() {
  try {
    const st = await getCrmState();
    if (st.imported) return st;
    const { syncFromSite } = await import("./automations");
    await syncFromSite();
    await saveState({ imported: new Date().toISOString() });
    return await ensureWebhooks();
  } catch (e) {
    console.error("[crm] ensureCrmReady", e);
    return {};
  }
}
