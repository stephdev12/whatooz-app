/**
 * Minimal Resend client (https://resend.com/docs/api-reference/emails/send-email).
 * Uses fetch directly: no extra dependency.
 */
export interface SendEmailInput {
  to: string | string[]
  subject: string
  html: string
  text?: string
  replyTo?: string
}

export async function sendEmail(input: SendEmailInput): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const apiKey = process.env.RESEND_API_KEY
  const from = process.env.EMAIL_FROM || 'Whatooz <onboarding@resend.dev>'
  if (!apiKey) return { ok: false, error: 'RESEND_API_KEY non configurée' }

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from,
        to: Array.isArray(input.to) ? input.to : [input.to],
        subject: input.subject,
        html: input.html,
        text: input.text,
        reply_to: input.replyTo,
      }),
    })
    const data: any = await res.json().catch(() => ({}))
    if (!res.ok) return { ok: false, error: data?.message || `Resend HTTP ${res.status}` }
    return { ok: true, id: data.id }
  } catch (e: any) {
    return { ok: false, error: e?.message || 'Envoi impossible' }
  }
}

/** Escapes user-provided text before inserting it into email HTML. */
export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}
