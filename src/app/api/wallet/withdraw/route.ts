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
    const { amount, phone } = await req.json()
    const value = Number(amount)
    if (!Number.isFinite(value) || value <= 0) {
      return NextResponse.json({ error: 'Montant invalide' }, { status: 400 })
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

    if (error) {
      const known = Object.keys(ERRORS).find((k) => error.message?.includes(k))
      if (known) {
        const [status, message] = ERRORS[known]
        return NextResponse.json({ error: message }, { status })
      }
      throw error
    }

    return NextResponse.json({ success: true, withdrawalId }, { status: 200 })
  } catch (error) {
    console.error('Withdrawal error:', error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}
