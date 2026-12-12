import { getSettings } from "@/lib/settings";
import "server-only";
import nodemailer from "nodemailer";

let transporter: nodemailer.Transporter | null = null;
function getTransport() {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER) return null;
  if (!transporter) {
    const port = Number(process.env.SMTP_PORT || 465);
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST, port, secure: port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
  }
  return transporter;
}

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Branded HTML e-mail. `lines` are paragraphs; optional call-to-action button. */
export function emailHtml(title: string, lines: string[], cta?: { label: string; url: string }) {
  return `<!doctype html><html><body style="margin:0;background:#f6f4ef;font-family:Arial,'Noto Sans Armenian',sans-serif;color:#1c2433">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #e6e0d3">
<tr><td style="background:#0f2440;padding:22px 28px;color:#e3c47c;font-size:18px;font-weight:bold">ALTA Academy · Education Center</td></tr>
<tr><td style="padding:28px"><h1 style="font-size:20px;margin:0 0 14px;color:#0f2440">${esc(title)}</h1>
${lines.map((l) => `<p style="margin:0 0 12px;line-height:1.6">${esc(l)}</p>`).join("")}
${cta ? `<p style="margin:22px 0 0"><a href="${cta.url}" style="background:#16365c;color:#fff;text-decoration:none;padding:12px 22px;border-radius:999px;display:inline-block;font-weight:bold">${esc(cta.label)}</a></p>` : ""}
</td></tr><!--ALTA_SIGNATURE--></table></td></tr></table></body></html>`;
}

/** Signature of ALTA Academy's executive director, added to every e-mail that goes to learners / clients (not to the academy's own inbox). */
const SIGNATURE = `<tr><td style="padding:0 28px 26px"><table role="presentation" cellpadding="0" cellspacing="0" style="border-top:1px solid #e6e0d3;padding-top:16px;width:100%"><tr><td style="font-size:14px;line-height:1.6;color:#1c2433">
<p style="margin:0 0 6px;color:#5b6474">Հարգանքով՝ / С уважением, / Best regards,</p>
<p style="margin:0;font-weight:bold;color:#0f2440">Արմեն Հովհաննիսյան · Armen Hovhannisyan</p>
<p style="margin:0;color:#5b6474">Գործադիր տնօրեն · Executive Director</p>
<p style="margin:6px 0 0;color:#16365c">ALTA Academy · <a href="mailto:info@altaacademy.am" style="color:#16365c">info@altaacademy.am</a> · <a href="https://altaacademy.am" style="color:#16365c">altaacademy.am</a></p>
</td></tr></table></td></tr>`;

export const mailEnabled = () => Boolean(process.env.SMTP_HOST && process.env.SMTP_USER);

/** Sends an e-mail. Never throws. Returns true when it was handed to the SMTP server. */
export async function sendMail(to: string, subject: string, html: string): Promise<boolean> {
  const t = getTransport();
  if (!t) {
    console.info(`[mail:dev] to=${to} subject=${subject}`);
    return false;
  }
  try {
    // replies always reach the academy inbox (the address set in Admin → Settings), whatever account sends
    const st = await getSettings().catch(() => null);
    const replyTo = st ? st.contacts.email || st.adminEmail : undefined;
    const internal = [st?.adminEmail, st?.contacts.email, process.env.ADMIN_EMAIL, process.env.SMTP_USER]
      .filter(Boolean).map((a) => a!.toLowerCase()).includes(to.toLowerCase());
    const body = html.replace("<!--ALTA_SIGNATURE-->", internal ? "" : SIGNATURE);
    await t.sendMail({ from: process.env.MAIL_FROM || process.env.SMTP_USER, to, subject, html: body, replyTo });
    return true;
  } catch (e) {
    console.error("[mail] failed", e);
    return false;
  }
}
