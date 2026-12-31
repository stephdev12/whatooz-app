import { NextResponse } from 'next/server'
import { requireOrgMember } from '@/lib/auth/guard'
import { getActivity, getSituation } from '@/lib/analytics'
import { isValidTimezone } from '@/lib/campaigns/schedule'
import { supabaseAdmin } from '@/lib/supabase/admin'

export const dynamic = 'force-dynamic'

/** GET /api/overview?days=7|30|90&tz=Africa/Douala — everything the home page shows. */
export async function GET(request: Request) {
  const g = await requireOrgMember(request)
  if (!g.ok) return g.response
  const params = new URL(request.url).searchParams
  const days = Math.min(90, Math.max(7, Number(params.get('days')) || 30))
  const tz = params.get('tz')
  const head = { count: 'exact' as const, head: true }
  const has = async (table: string) => ((await supabaseAdmin.from(table).select('organization_id', head).eq('organization_id', g.ctx.orgId)).count ?? 0) > 0
  try {
    const [activity, situation, number, automation, ai, members, invited, currency] = await Promise.all([
      getActivity(g.ctx.orgId, days, tz && isValidTimezone(tz) ? tz : undefined),
      getSituation(g.ctx.orgId),
      has('whatsapp_config'),
      has('automations'),
      has('mcp_connections'),
      supabaseAdmin.from('organization_members').select('id', head).eq('organization_id', g.ctx.orgId),
      has('organization_invitations'),
      supabaseAdmin.from('orders').select('currency').eq('organization_id', g.ctx.orgId).order('created_at', { ascending: false }).limit(1).maybeSingle(),
    ])
    return NextResponse.json({ ...activity, situation, setup: { number, automation, ai, team: invited || (members.count ?? 0) > 1 }, currency: currency.data?.currency ?? 'XOF' })
  } catch (e) {
    console.error('[Overview]', e)
    return NextResponse.json({ error: 'Statistiques indisponibles' }, { status: 500 })
  }
}
