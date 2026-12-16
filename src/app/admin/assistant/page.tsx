import Link from "next/link";
import { redirect } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { db, s } from "@/db";
import { requireAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Shortcut: opens the conversations of ALTA's own site assistant (the one embedded on altaacademy.am). */
export default async function AdminAssistant() {
  await requireAdmin();
  const key = process.env.SITE_AGENT_KEY;
  const [bySite] = key ? await db.select({ id: s.agentBots.id }).from(s.agentBots).where(eq(s.agentBots.publicKey, key)).limit(1) : [];
  const [internal] = bySite ? [] : await db.select({ id: s.agentBots.id }).from(s.agentBots).where(eq(s.agentBots.internal, true)).orderBy(desc(s.agentBots.createdAt)).limit(1);
  const bot = bySite ?? internal;
  if (bot) redirect(`/hy/account/agent/${bot.id}?tab=chats`);
  return (
    <div className="card p-6">
      <h1 className="m-0 font-serif text-[24px] font-bold text-navy-900">Օգնականի զրույցներ</h1>
      <p className="text-muted">ALTA-ի սեփական օգնականը դեռ ստեղծված չէ։ Ստեղծեք այն <Link href="/hy/account/agent">ձեր անձնական էջից</Link>։</p>
    </div>
  );
}
