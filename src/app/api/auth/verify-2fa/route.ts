import { timingSafeEqual } from 'crypto'
import { NextResponse } from 'next/server'
import { rateLimit } from '@/lib/rate-limit'
import { supabaseAdmin } from '@/lib/supabase/admin'

const fail = (error: string, status = 400) => NextResponse.json({ error }, { status })

/** Checks the code received on WhatsApp. Five tries per code, then a new one is needed. */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  const phone = String(body?.phone ?? '').replace(/\D/g, '').replace(/^00/, '')
  const typed = String(body?.code ?? '').trim()
  if (!phone || !/^\d{6}$/.test(typed)) return fail('Code invalide')
  // Counted in one step: tries sent at the same time cannot slip past the limit below
  if (!(await rateLimit(`code-try:${phone}`, 15, 600))) return fail('Trop d’essais. Réessayez dans quelques minutes.', 429)

  // The latest code for this phone: never searched by code, which would allow guessing
  const { data } = await supabaseAdmin
    .from('verification_codes')
    .select('id, code, attempts')
    .eq('phone', phone)
    .gte('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (!data || data.attempts >= 5) return fail('Code expiré. Demandez-en un nouveau.')

  if (data.code.length !== typed.length || !timingSafeEqual(Buffer.from(typed), Buffer.from(data.code))) {
    await supabaseAdmin.from('verification_codes').update({ attempts: data.attempts + 1 }).eq('id', data.id)
    return fail('Code invalide')
  }
  await supabaseAdmin.from('verification_codes').delete().eq('phone', phone)
  return NextResponse.json({ success: true })
}
