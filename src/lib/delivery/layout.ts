import { APP_URL } from "@/lib/constants";

/**
 * The frame every e-mail of the product wears, the same as the account
 * system's own (supabase/templates, built by scripts/build-auth-emails.mjs:
 * keep the two alike). It is the app's own look: the logo tile and the
 * "morada gestion" wordmark over the workspace's cool ground, the message in
 * a white card with a hairline edge, one pill button in the brand's teal, a
 * quiet foot. Tables and inline styles only, since mail clients read nothing
 * else; system fonts; no tracking. The one image is the logo tile, served by
 * the app; where images are off, its cell still shows as a teal square beside
 * the wordmark. Text given here is already escaped by the caller
 * (escapeHtml): this file adds markup, never content.
 */
const INK = "#14232a";
const SOFT = "#4a5b63";
const QUIET = "#6b7b83";
const TEAL = "#10505c";
const TEAL_LIGHT = "#1f7c8e";
const GROUND = "#f3f6f8";
const EDGE = "#e3e9ec";
const TINT = "#eef7f8";
export const MAIL_FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,Helvetica,Arial,sans-serif";
const MONO = "ui-monospace,SFMono-Regular,'SF Mono',Menlo,Consolas,'Liberation Mono',monospace";
/** The logo tile. Always the production app's copy: a mail outlives the deployment that sent it. */
export const MAIL_LOGO = "https://app.morada.lu/icons/icon-192.png";

/** A paragraph of the message. */
export const mailParagraph = (escaped: string): string => `<p style="margin:0 0 16px;color:${SOFT};font-size:16px;line-height:1.65;">${escaped}</p>`;
/** The first line: who the message is for, or what it is about. */
export const mailLead = (escaped: string): string => `<p style="margin:0 0 14px;color:${INK};font-size:22px;line-height:1.3;font-weight:700;letter-spacing:-0.4px;">${escaped}</p>`;
/** A small label above the first line: what kind of message this is. */
export const mailEyebrow = (escaped: string): string =>
  `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 18px;"><tr><td bgcolor="${TINT}" style="padding:6px 12px;border-radius:999px;color:${TEAL};font-size:11px;line-height:14px;font-weight:700;letter-spacing:1.1px;text-transform:uppercase;">${escaped}</td></tr></table>`;
/** A quiet line under the message: a link in full, a date, why the mail was sent. */
export const mailNote = (escaped: string): string => `<p style="margin:0 0 10px;color:${QUIET};font-size:13px;line-height:1.6;word-break:break-word;overflow-wrap:anywhere;">${escaped}</p>`;
/** What someone wrote, quoted. */
export const mailQuote = (escaped: string): string =>
  `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 18px;"><tr><td bgcolor="${GROUND}" style="padding:14px 16px;border:1px solid ${EDGE};border-radius:14px;color:${INK};font-size:15px;line-height:1.6;white-space:pre-wrap;">${escaped}</td></tr></table>`;
/** A code to type, set apart and easy to read aloud. */
export const mailCode = (escaped: string): string =>
  `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 22px;"><tr><td align="center" bgcolor="${GROUND}" style="padding:18px 12px;border:1px solid ${EDGE};border-radius:14px;color:${TEAL};font-family:${MONO};font-size:30px;line-height:36px;font-weight:700;letter-spacing:6px;">${escaped}</td></tr></table>`;

/** The one action of the mail. `href` and `label` are escaped by the caller. */
export function mailButton(label: string, href: string): string {
  return `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:6px 0 22px;"><tr><td align="center" bgcolor="${TEAL}" style="border-radius:999px;mso-padding-alt:15px 28px;"><a href="${href}" style="display:inline-block;padding:15px 28px;font-size:16px;line-height:20px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:999px;">${label}</a></td></tr></table>`;
}

/** The logo tile and the wordmark, as the app's own bar shows them. */
export function mailBrand(home: string): string {
  return `<table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>
<td bgcolor="${TEAL}" width="36" height="36" style="width:36px;height:36px;border-radius:10px;line-height:0;font-size:0;"><a href="${home}" style="text-decoration:none;"><img src="${MAIL_LOGO}" width="36" height="36" alt="" style="display:block;width:36px;height:36px;border:0;border-radius:10px;"></a></td>
<td style="padding-left:10px;font-size:21px;line-height:36px;font-weight:700;letter-spacing:-0.5px;"><a href="${home}" style="color:#0e414c;text-decoration:none;">morada <span style="color:${TEAL_LIGHT};">gestion</span></a></td>
</tr></table>`;
}

/** The whole message, framed. */
export function mailFrame(inner: string): string {
  return `<div style="margin:0;padding:0;background:${GROUND};font-family:${MAIL_FONT};-webkit-text-size-adjust:100%;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="${GROUND}"><tr><td align="center" style="padding:36px 16px 40px;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;">
<tr><td style="padding:0 4px 22px;">${mailBrand(APP_URL)}</td></tr>
<tr><td bgcolor="#ffffff" style="padding:32px 30px 20px;border:1px solid ${EDGE};border-radius:20px;">
${inner}
</td></tr>
<tr><td style="padding:20px 6px 0;color:${QUIET};font-size:12px;line-height:1.7;">Morada Gestion · <a href="https://app.morada.lu" style="color:${QUIET};text-decoration:underline;">app.morada.lu</a></td></tr>
</table>
</td></tr></table>
</div>`;
}
