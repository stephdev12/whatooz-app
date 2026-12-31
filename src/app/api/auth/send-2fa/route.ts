import { randomInt } from 'crypto'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { clientIp, rateLimit } from '@/lib/rate-limit'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { META_API_BASE } from '@/lib/whatsapp/config'

const Body = z.object({ phone: z.string().transform((p) => p.replace(/\D/g, '').replace(/^00/, '')).pipe(z.string().min(8).max(15)), email: z.string().trim().email() })
const fail = (error: string, status: number) => NextResponse.json({ error }, { status })

/** Sends a six-digit code from the platform's own WhatsApp number. Each one costs money, hence the limits. */
export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return fail('Vérifiez votre numéro et votre e-mail.', 400)
  const { phone, email } = parsed.data

  const { META_ACCESS_TOKEN: token, WHATSAPP_PHONE_ID: from } = process.env
  if (!token || !from) {
    console.error('[Sign-up code] META_ACCESS_TOKEN or WHATSAPP_PHONE_ID is missing')
    return fail('Les inscriptions sont fermées un instant. Réessayez plus tard.', 503)
  }

  const allowed =
    (await rateLimit(`code-ip:${clientIp(request)}`, 10, 3600)) && (await rateLimit(`code-phone:${phone}`, 3, 600)) && (await rateLimit('code-all', 300, 3600))
  if (!allowed) return fail('Trop de demandes. Réessayez dans quelques minutes.', 429)

  const { data: known } = await supabaseAdmin.from('profiles').select('id').ilike('email', email.replace(/[\\%_]/g, '\\$&')).limit(1)
  if (known?.length) return fail('Ce compte existe déjà. Connectez-vous.', 400)

  const code = randomInt(0, 1_000_000).toString().padStart(6, '0')
  const { error } = await supabaseAdmin.from('verification_codes').insert({ phone, code, expires_at: new Date(Date.now() + 10 * 60_000).toISOString() })
  if (error) {
    console.error('[Sign-up code]', error)
    return fail('Le code n’a pas pu être créé. Réessayez.', 500)
  }

  const parameters = [{ type: 'text', text: code }]
  const send = (components: unknown[]) =>
    fetch(`${META_API_BASE}/${from}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: phone, type: 'template', template: { name: 'whatooz', language: { code: 'fr' }, components } }),
    })
  const button = { type: 'button', sub_type: 'url', index: '0', parameters }
  let answer = await send([{ type: 'body', parameters }, button])
  if (!answer.ok) {
    const problem = JSON.stringify(await answer.json().catch(() => null))
    // Some approved versions of the template only carry the code in the button
    if (/format does not match/i.test(problem)) answer = await send([button])
    if (!answer.ok) {
      console.error('[Sign-up code] refused by WhatsApp:', problem)
      return fail('WhatsApp n’a pas pu envoyer le code. Vérifiez le numéro.', 502)
    }
  }
  return NextResponse.json({ success: true })
}
