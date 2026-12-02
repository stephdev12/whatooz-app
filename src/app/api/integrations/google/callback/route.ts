import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { getSessionUser } from '@/lib/auth/guard'
import { encrypt } from '@/lib/whatsapp/encryption'
import { exchangeCode, fetchGoogleEmail, verifyState } from '@/lib/integrations/google'

export const dynamic = 'force-dynamic'

/** OAuth redirect target. Stores encrypted tokens, then returns to the builder (popup-friendly). */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const state = verifyState(sp.get('state') || '')
  const back = (status: string, extra = '') => {
    const to = new URL(state?.returnTo || '/dashboard/automations', request.nextUrl.origin)
    to.searchParams.set('google', status)
    if (extra) to.searchParams.set('reason', extra)
    return NextResponse.redirect(to)
  }

  if (!state) return back('error', 'state')
  if (sp.get('error')) return back('cancelled')

  const user = await getSessionUser()
  if (!user || user.id !== state.userId) return back('error', 'session')

  try {
    const tokens = await exchangeCode(sp.get('code') || '')
    const email = await fetchGoogleEmail(tokens.access_token)

    const row: Record<string, unknown> = {
      organization_id: state.orgId,
      provider: 'google',
      account_email: email,
      scopes: tokens.scope,
      access_token_encrypted: encrypt(tokens.access_token),
      expires_at: new Date(Date.now() + tokens.expires_in * 1000).toISOString(),
      status: 'active',
      created_by: user.id,
      updated_at: new Date().toISOString(),
    }
    if (tokens.refresh_token) row.refresh_token_encrypted = encrypt(tokens.refresh_token)

    const { error } = await supabaseAdmin
      .from('integration_connections')
      .upsert(row, { onConflict: 'organization_id,provider,account_email' })
    if (error) throw error
    return back('connected')
  } catch (e) {
    console.error('[Google OAuth] callback error', e)
    return back('error', 'exchange')
  }
}
