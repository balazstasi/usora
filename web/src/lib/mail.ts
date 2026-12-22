import "server-only";
import type { Mail } from "./notices";

const API = process.env.AGENTMAIL_BASE_URL || "https://api.agentmail.to";

export const canMail = () => !!process.env.AGENTMAIL_API_KEY && !!process.env.MAIL_INBOX;

const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
export const APP_URL = process.env.APP_URL || (host ? `https://${host}` : "http://localhost:3077");

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

function html({ subject, lines, button }: Mail, link: string) {
  const font = "font-family:Lexend,Verdana,Helvetica,sans-serif;color:#000";
  return `<!doctype html><html lang="en"><body style="margin:0;background:#ffc567;padding:28px 14px;${font}">
<table role="presentation" align="center" width="100%" style="max-width:440px;margin:0 auto;background:#fff;border:3px solid #000;border-radius:26px"><tr><td style="padding:28px 26px;${font}">
<p style="margin:0 0 18px;font-size:20px;font-weight:900">usora</p>
<h1 style="margin:0 0 14px;font-size:25px;line-height:1.2;font-weight:900">${esc(subject)}</h1>
${lines.map((l) => `<p style="margin:0 0 10px;font-size:16px;line-height:1.5">${esc(l)}</p>`).join("\n")}
<p style="margin:24px 0 0"><a href="${esc(link)}" style="display:block;background:#fd5a46;border:3px solid #000;border-radius:18px;padding:15px;text-align:center;font-size:17px;font-weight:700;color:#000;text-decoration:none">${esc(button)}</a></p>
</td></tr></table>
<p style="margin:18px auto 0;max-width:440px;text-align:center;font-size:13px"><a href="${APP_URL}/me" style="color:#000">Turn these emails off</a></p>
</body></html>`;
}

export async function sendMail(to: string, mail: Mail, link: string) {
  const res = await fetch(`${API}/v0/inboxes/${encodeURIComponent(process.env.MAIL_INBOX!)}/messages/send`, {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.AGENTMAIL_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({
      to,
      subject: mail.subject,
      text: `${mail.lines.join("\n")}\n\n${mail.button}: ${link}\n\nTurn these emails off: ${APP_URL}/me`,
      html: html(mail, link),
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Mail service answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
}
