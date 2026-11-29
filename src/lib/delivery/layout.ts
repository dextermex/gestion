import { MORADA_URL } from "@/lib/constants";

/**
 * The frame every e-mail of the product wears, the same as the account
 * system's own (supabase/templates): the wordmark over a sand ground, the
 * message in a white card, one pill button in the brand's teal, a quiet
 * foot. Tables and inline styles only, since mail clients read nothing
 * else; no image, no tracking. Text given here is already escaped by the
 * caller (escapeHtml): this file adds markup, never content.
 */
const INK = "#173d42";
const SOFT = "#526467";
const QUIET = "#697577";
const TEAL = "#10505c";

/** A paragraph of the message. */
export const mailParagraph = (escaped: string): string => `<p style="margin:0 0 16px;color:${SOFT};font-size:16px;line-height:1.65;">${escaped}</p>`;
/** The first line: who the message is for. */
export const mailLead = (escaped: string): string => `<p style="margin:0 0 16px;color:${INK};font-size:18px;line-height:1.5;font-weight:700;">${escaped}</p>`;
/** A quiet line under the message: a link in full, a date, why the mail was sent. */
export const mailNote = (escaped: string): string => `<p style="margin:0 0 10px;color:${QUIET};font-size:13px;line-height:1.6;word-break:break-word;overflow-wrap:anywhere;">${escaped}</p>`;
/** What someone wrote, quoted. */
export const mailQuote = (escaped: string): string => `<blockquote style="margin:0 0 18px;padding:10px 16px;border-left:3px solid #d9d2c5;color:#3d4a44;font-size:15px;line-height:1.6;white-space:pre-wrap;">${escaped}</blockquote>`;

/** The one action of the mail. `href` and `label` are escaped by the caller. */
export function mailButton(label: string, href: string): string {
  return `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:8px 0 22px;"><tr><td align="center" bgcolor="${TEAL}" style="border-radius:28px;mso-padding-alt:16px 26px;"><a href="${href}" style="display:inline-block;padding:16px 26px;font-size:16px;line-height:20px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:28px;">${label}</a></td></tr></table>`;
}

/** The whole message, framed. */
export function mailFrame(inner: string): string {
  return `<div style="margin:0;padding:0;background:#f6f3ee;font-family:Arial,Helvetica,sans-serif;-webkit-text-size-adjust:100%;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#f6f3ee"><tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;">
<tr><td style="padding:4px 8px 26px;"><a href="${MORADA_URL}" style="font-size:30px;font-weight:700;letter-spacing:-1.4px;color:${TEAL};text-decoration:none;">morada<span style="color:#c64a29;">.</span></a></td></tr>
<tr><td bgcolor="#ffffff" style="padding:32px 28px 22px;border:1px solid #e9e5dd;border-radius:24px;">
${inner}
</td></tr>
<tr><td style="padding:24px 8px 8px;color:${QUIET};font-size:12px;line-height:1.7;">Morada · <a href="${MORADA_URL}" style="color:${QUIET};text-decoration:underline;">morada.lu</a></td></tr>
</table>
</td></tr></table>
</div>`;
}
