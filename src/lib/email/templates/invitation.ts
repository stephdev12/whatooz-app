import { escapeHtml } from '../resend'

const ROLE_LABELS: Record<string, { label: string; desc: string }> = {
  ADMIN: { label: 'Administrateur', desc: "gérer l'équipe, les intégrations et la facturation" },
  MANAGER: { label: 'Manager', desc: 'gérer les automatisations, campagnes et le catalogue' },
  AGENT: { label: 'Agent', desc: 'répondre aux clients dans la boîte de réception' },
  VIEWER: { label: 'Observateur', desc: 'consulter les conversations et les statistiques' },
}

export function roleLabel(role: string) {
  return ROLE_LABELS[role]?.label ?? role
}

export function invitationEmail(p: {
  orgName: string
  inviterName: string
  role: string
  link: string
  message?: string | null
  expiresInDays: number
}) {
  const org = escapeHtml(p.orgName)
  const inviter = escapeHtml(p.inviterName)
  const role = ROLE_LABELS[p.role] ?? { label: p.role, desc: '' }
  const msg = p.message ? escapeHtml(p.message).replace(/\n/g, '<br>') : ''

  const subject = `${p.inviterName} vous invite à rejoindre ${p.orgName} sur Whatooz`

  const html = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#18181b">
<div style="display:none;max-height:0;overflow:hidden">${inviter} vous invite à rejoindre ${org} en tant que ${role.label}.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:32px 12px">
<tr><td align="center">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid #e4e4e7">
    <tr><td style="padding:28px 32px 0">
      <table role="presentation" cellpadding="0" cellspacing="0"><tr>
        <td style="width:36px;height:36px;border-radius:10px;background:#fe5105;color:#fff;font-weight:800;font-size:18px;text-align:center;vertical-align:middle">W</td>
        <td style="padding-left:10px;font-weight:700;font-size:17px;letter-spacing:-0.2px">Whatooz</td>
      </tr></table>
    </td></tr>
    <tr><td style="padding:28px 32px 8px">
      <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;letter-spacing:-0.3px">Rejoignez <span style="color:#fe5105">${org}</span></h1>
      <p style="margin:0;font-size:15px;line-height:1.6;color:#3f3f46">
        <strong>${inviter}</strong> vous invite à rejoindre l'espace <strong>${org}</strong> sur Whatooz, la plateforme d'automatisation WhatsApp.
      </p>
    </td></tr>
    <tr><td style="padding:16px 32px 0">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff7f2;border:1px solid #ffd9c7;border-radius:14px">
        <tr><td style="padding:14px 16px;font-size:14px;line-height:1.5;color:#3f3f46">
          Votre rôle : <strong style="color:#c2410c">${role.label}</strong><br>
          <span style="color:#71717a">Vous pourrez ${escapeHtml(role.desc)}.</span>
        </td></tr>
      </table>
    </td></tr>
    ${msg ? `<tr><td style="padding:16px 32px 0">
      <div style="border-left:3px solid #fe5105;padding:4px 0 4px 14px;font-size:14px;line-height:1.6;color:#52525b;font-style:italic">${msg}</div>
    </td></tr>` : ''}
    <tr><td align="center" style="padding:28px 32px 8px">
      <a href="${p.link}" style="display:inline-block;background:#fe5105;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:14px 32px;border-radius:12px">Accepter l'invitation</a>
    </td></tr>
    <tr><td style="padding:8px 32px 28px;font-size:12px;line-height:1.6;color:#a1a1aa;text-align:center">
      Ce lien expire dans ${p.expiresInDays} jours. Si le bouton ne fonctionne pas, copiez ce lien :<br>
      <a href="${p.link}" style="color:#fe5105;word-break:break-all">${p.link}</a>
    </td></tr>
    <tr><td style="padding:18px 32px;background:#fafafa;border-top:1px solid #f4f4f5;font-size:12px;line-height:1.5;color:#a1a1aa">
      Vous n'attendiez pas cette invitation ? Ignorez simplement cet e-mail : aucun compte ne sera créé.
    </td></tr>
  </table>
</td></tr></table>
</body></html>`

  const text = `${p.inviterName} vous invite à rejoindre ${p.orgName} sur Whatooz en tant que ${role.label}.
${p.message ? `\n« ${p.message} »\n` : ''}
Accepter l'invitation : ${p.link}
Ce lien expire dans ${p.expiresInDays} jours.`

  return { subject, html, text }
}
