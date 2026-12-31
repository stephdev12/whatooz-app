import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { requireOrgMember } from '@/lib/auth/guard'

const ERRORS: Record<string, [number, string]> = {
  INVALID_AMOUNT: [400, 'Montant invalide'],
  WALLET_NOT_FOUND: [404, 'Portefeuille introuvable'],
  INSUFFICIENT_FUNDS: [400, 'Solde insuffisant'],
}

export async function POST(req: NextRequest) {
  // Only OWNER / ADMIN can withdraw funds
  const g = await requireOrgMember(req, { minRole: 'ADMIN' })
  if (!g.ok) return g.response
  const { orgId } = g.ctx

  try {
    const { amount, phone, method } = await req.json()
    const value = Number(amount)
    if (!Number.isFinite(value) || value < 1000) {
      return NextResponse.json({ error: 'Le retrait minimum est de 1 000.' }, { status: 400 })
    }
    if (typeof phone !== 'string' || !/^\+?\d{8,15}$/.test(phone.replace(/\s/g, ''))) {
      return NextResponse.json({ error: 'Numéro de téléphone invalide' }, { status: 400 })
    }

    // Atomic (row-locked) debit + withdrawal record + ledger entry
    const { data: withdrawalId, error } = await supabaseAdmin.rpc('request_withdrawal', {
      p_org_id: orgId,
      p_amount: value,
      p_phone: phone.replace(/\s/g, ''),
      p_idempotency_key: req.headers.get('idempotency-key'),
    })

    // Same request sent twice (double click, lost answer): the first one counts
    if (error?.code === '23505') return NextResponse.json({ success: true })
    if (error) {
      const known = Object.keys(ERRORS).find((k) => error.message?.includes(k))
      if (known) {
        const [status, message] = ERRORS[known]
        return NextResponse.json({ error: message }, { status })
      }
      throw error
    }

    if (typeof method === 'string' && method.trim()) {
      await supabaseAdmin.from('withdrawals').update({ method: method.trim().slice(0, 40) }).eq('id', withdrawalId)
    }
    return NextResponse.json({ success: true, withdrawalId }, { status: 200 })
  } catch (error) {
    console.error('Withdrawal error:', error)
    return NextResponse.json({ error: 'Le retrait n’a pas pu être demandé. Réessayez.' }, { status: 500 })
  }
}
