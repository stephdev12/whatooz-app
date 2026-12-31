import { after, NextResponse } from 'next/server'
import { z } from 'zod'
import { sendEmail } from '@/lib/email/resend'
import { passwordEmail } from '@/lib/email/templates/password'
import { clientIp, rateLimit } from '@/lib/rate-limit'
import { siteUrl } from '@/lib/site'
import { supabaseAdmin } from '@/lib/supabase/admin'

const Body = z.object({ email: z.string().trim().toLowerCase().email().max(200) })

/**
 * E-mails a link to choose a new password.
 * The answer is the same, and as quick, whether the account exists or not.
 */
export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Vérifiez votre adresse e-mail.' }, { status: 400 })
  const { email } = parsed.data

  if (!(await rateLimit(`forgot-ip:${clientIp(request)}`, 10, 3600))) {
    return NextResponse.json({ error: 'Trop de demandes. Réessayez dans une heure.' }, { status: 429 })
  }
  if (!(await rateLimit(`forgot-email:${email}`, 5, 86_400))) {
    return NextResponse.json({ error: 'Plusieurs liens ont déjà été demandés. Regardez aussi dans vos indésirables.' }, { status: 429 })
  }

  after(async () => {
    const { data, error } = await supabaseAdmin.auth.admin.generateLink({ type: 'recovery', email })
    if (error) {
      if (error.code !== 'user_not_found') console.error('[Forgot password]', error.message)
      return
    }
    // After the #, the key never reaches a server or its logs
    const sent = await sendEmail({ to: email, ...passwordEmail(`${siteUrl()}/reset#${data.properties.hashed_token}`) })
    if (!sent.ok) console.error('[Forgot password]', sent.error)
  })
  return NextResponse.json({ success: true })
}
