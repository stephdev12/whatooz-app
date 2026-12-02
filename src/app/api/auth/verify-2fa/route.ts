import { timingSafeEqual } from 'crypto'
import { NextResponse } from 'next/server'
import { getSupabaseAdmin } from '@/lib/supabase/admin'

export async function POST(req: Request) {
  try {
    const { phone, code } = await req.json()
    if (!phone || !code) {
      return NextResponse.json({ error: 'Phone and code are required' }, { status: 400 })
    }

    const supabase = getSupabaseAdmin()
    const MAX_ATTEMPTS = 5

    // Latest unexpired code for this phone (never query by code: that allows guessing)
    const { data } = await supabase
      .from('verification_codes')
      .select('id, code, attempts')
      .eq('phone', phone)
      .gte('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (!data || data.attempts >= MAX_ATTEMPTS) {
      return NextResponse.json({ error: 'Code expiré ou trop de tentatives. Demandez un nouveau code.' }, { status: 400 })
    }

    const a = Buffer.from(String(code).trim())
    const b = Buffer.from(data.code)
    const valid = a.length === b.length && timingSafeEqual(a, b)

    if (!valid) {
      await supabase.from('verification_codes').update({ attempts: data.attempts + 1 }).eq('id', data.id)
      return NextResponse.json({ error: 'Code invalide' }, { status: 400 })
    }

    // Single use
    await supabase.from('verification_codes').delete().eq('phone', phone)

    return NextResponse.json({ success: true, message: 'Code verified successfully' })
  } catch (err: any) {
    console.error('verify-2fa error:', err)
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}
