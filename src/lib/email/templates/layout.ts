import { siteUrl } from '@/lib/site'
import { escapeHtml } from '../resend'

/** The frame every e-mail shares: logo, rows, closing note. `rows` and `note` are HTML. */
export function emailPage(p: { subject: string; preview: string; rows: string; note: string }) {
  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(p.subject)}</title></head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#18181b">
<div style="display:none;max-height:0;overflow:hidden">${p.preview}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:32px 12px">
<tr><td align="center">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid #e4e4e7">
    <tr><td style="padding:28px 32px 0">
      <img src="${siteUrl()}/email-logo.png" alt="Whatooz" width="96" style="display:block;border:0;width:96px;height:auto">
    </td></tr>
    ${p.rows}
    <tr><td style="padding:18px 32px;background:#fafafa;border-top:1px solid #f4f4f5;font-size:12px;line-height:1.5;color:#71717a">
      ${p.note}
    </td></tr>
  </table>
</td></tr></table>
</body></html>`
}

/** The one action of the e-mail, with its address in full for apps that hide buttons. */
export function emailAction(label: string, link: string, hint: string) {
  return `<tr><td align="center" style="padding:28px 32px 8px">
      <a href="${link}" style="display:inline-block;background:#fe5105;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:14px 32px;border-radius:12px">${label}</a>
    </td></tr>
    <tr><td style="padding:8px 32px 28px;font-size:12px;line-height:1.6;color:#71717a;text-align:center">
      ${hint} Si le bouton ne fonctionne pas, copiez ce lien :<br>
      <a href="${link}" style="color:#fe5105;word-break:break-all">${link}</a>
    </td></tr>`
}
