import { randomInt } from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { requireOrgMember } from '@/lib/auth/guard'
import { supabaseAdmin } from '@/lib/supabase/admin'

export const dynamic = 'force-dynamic'

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // no 0/O, 1/I
const newCode = () => Array.from({ length: 12 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')

/** GET — the code that lets a teammate join (OWNER/ADMIN). */
export async function GET(request: NextRequest) {
  const g = await requireOrgMember(request, { minRole: 'ADMIN' })
  if (!g.ok) return g.response
  const { data, error } = await supabaseAdmin.from('organizations').select('access_code').eq('id', g.ctx.orgId).single()
  if (error) return NextResponse.json({ error: 'Code indisponible' }, { status: 500 })
  return NextResponse.json({ access_code: data.access_code })
}

/** POST — replaces the code; the previous one stops working (OWNER/ADMIN). */
export async function POST(request: NextRequest) {
  const g = await requireOrgMember(request, { minRole: 'ADMIN' })
  if (!g.ok) return g.response
  const { data, error } = await supabaseAdmin
    .from('organizations')
    .update({ access_code: newCode() })
    .eq('id', g.ctx.orgId)
    .select('access_code')
    .single()
  if (error) return NextResponse.json({ error: "Le code n'a pas pu être renouvelé" }, { status: 500 })
  return NextResponse.json({ access_code: data.access_code })
}
