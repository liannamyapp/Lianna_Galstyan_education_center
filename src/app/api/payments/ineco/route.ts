import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, s } from "@/db";
import { inecoEnabled, syncInecoPayment } from "@/lib/payments/ineco";
import { siteUrl } from "@/lib/seo";

export const dynamic = "force-dynamic";

/**
 * Inecobank returnUrl / failUrl. The bank adds ?orderId=… — we never trust the query string:
 * the order id must be the one we stored for this payment, and the status is asked from the bank server-to-server.
 */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const locale = ["hy", "ru", "en"].includes(u.searchParams.get("locale") ?? "") ? u.searchParams.get("locale")! : "hy";
  const orderNo = Number(u.searchParams.get("no"));
  const bankOrderId = u.searchParams.get("orderId") || u.searchParams.get("mdOrder") || "";
  const [p] = Number.isInteger(orderNo) ? await db.select().from(s.payments).where(eq(s.payments.orderNo, orderNo)).limit(1) : [];
  if (!p || !inecoEnabled()) return NextResponse.redirect(`${siteUrl()}/${locale}/account`);
  try {
    if (bankOrderId && bankOrderId !== p.providerRef) throw new Error("orderId does not belong to this payment");
    await syncInecoPayment(p, locale);
  } catch (e) {
    console.error("[ineco]", e);
  }
  return NextResponse.redirect(`${siteUrl()}/${locale}/pay/result?id=${p.id}`);
}
