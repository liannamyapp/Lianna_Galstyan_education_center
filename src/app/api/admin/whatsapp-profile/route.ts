import { getCurrentUser } from "@/lib/auth";
import { siteUrl } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const GRAPH = "https://graph.facebook.com/v21.0";
const APP_ID = process.env.META_APP_ID || "1589932606529395"; // ALTA Academy CRM (public id)

/**
 * Sets ALTA's WhatsApp Business profile (logo, about, description, address, e-mail, site) through the Cloud API,
 * with the token stored in Vercel. Admin only; open /api/admin/whatsapp-profile while signed in as admin.
 */
export async function GET() {
  const me = await getCurrentUser();
  if (me?.role !== "ADMIN") return Response.json({ error: "Forbidden" }, { status: 403 });
  const phoneId = process.env.WHATSAPP_CLOUD_PHONE_ID, token = process.env.WHATSAPP_CLOUD_TOKEN;
  if (!phoneId || !token) return Response.json({ error: "WhatsApp Cloud API is not configured" }, { status: 400 });
  const auth = { Authorization: `Bearer ${token}` };
  const out: Record<string, unknown> = {};

  // 1. logo → resumable upload handle
  let handle: string | undefined;
  try {
    const img = Buffer.from(await (await fetch(`${siteUrl()}/whatsapp-profile.png`)).arrayBuffer());
    const sess = await fetch(`${GRAPH}/${APP_ID}/uploads?file_length=${img.length}&file_type=image/png&file_name=alta.png`, { method: "POST", headers: auth }).then((r) => r.json()) as { id?: string; error?: unknown };
    if (!sess.id) throw new Error(JSON.stringify(sess.error ?? sess));
    const up = await fetch(`${GRAPH}/${sess.id}`, { method: "POST", headers: { Authorization: `OAuth ${token}`, file_offset: "0" }, body: img }).then((r) => r.json()) as { h?: string; error?: unknown };
    if (!up.h) throw new Error(JSON.stringify(up.error ?? up));
    handle = up.h;
    out.logo = "uploaded";
  } catch (e) { out.logo = `error: ${(e as Error).message.slice(0, 300)}`; }

  // 2. profile
  const profile = {
    messaging_product: "whatsapp",
    about: "Ծրագրավորման և AI առցանց դասընթացներ · altaacademy.am",
    description: "ALTA Academy — ծրագրավորման և արհեստական բանականության առցանց կրթական կենտրոն Երևանում։ Frontend, Backend, Full-stack և AI դասընթացներ, մենթորություն, վկայական։ Գրեք մեզ, մեր օգնականը կպատասխանի շուտով։",
    address: "Ադոնցի 7, Արաբկիր, Երևան, Հայաստան",
    email: "info@altaacademy.am",
    websites: ["https://altaacademy.am"],
    vertical: "EDU",
    ...(handle ? { profile_picture_handle: handle } : {}),
  };
  const r = await fetch(`${GRAPH}/${phoneId}/whatsapp_business_profile`, { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify(profile) });
  out.profile = r.ok ? "updated" : `error ${r.status}: ${(await r.text()).slice(0, 300)}`;
  return Response.json(out);
}
