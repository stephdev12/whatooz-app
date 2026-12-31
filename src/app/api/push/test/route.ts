import { NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth/guard'
import { sendTo } from '@/lib/push/send'
import { rateLimit } from '@/lib/rate-limit'
import { supabaseAdmin } from '@/lib/supabase/admin'

/** POST — a first notification, to see that this device really gets them. */
export async function POST(request: Request) {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Connectez-vous pour continuer.' }, { status: 401 })
  if (!(await rateLimit(`push-test:${user.id}`, 10, 600))) return NextResponse.json({ error: 'Trop d’essais. Patientez quelques minutes.' }, { status: 429 })
  const { endpoint } = await request.json().catch(() => ({}))
  const { data } = await supabaseAdmin.from('push_devices').select('id, endpoint, p256dh, auth').eq('user_id', user.id).eq('endpoint', String(endpoint ?? ''))
  const sent = await sendTo(data ?? [], { title: 'Tout est prêt', body: 'Vos notifications arrivent bien ici.', url: '/dashboard', tag: 'essai' })
  return sent ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'L’essai n’est pas parti. Désactivez puis réactivez les notifications.' }, { status: 502 })
}
