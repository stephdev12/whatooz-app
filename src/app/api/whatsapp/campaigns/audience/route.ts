import { NextResponse } from 'next/server'
import { requireOrgMember } from '@/lib/auth/guard'
import { resolveRecipients } from '@/lib/campaigns/send'

export const dynamic = 'force-dynamic'

/** POST { target_type, target_tags, target_contacts } — how many people would receive it, and who for example. */
export async function POST(request: Request) {
  const g = await requireOrgMember(request, { minRole: 'MANAGER' })
  if (!g.ok) return g.response
  const body = await request.json().catch(() => null)
  try {
    const people = await resolveRecipients({
      organization_id: g.ctx.orgId,
      target_type: body?.target_type ?? 'all',
      target_tags: Array.isArray(body?.target_tags) ? body.target_tags : [],
      target_contacts: Array.isArray(body?.target_contacts) ? body.target_contacts : [],
    })
    return NextResponse.json({ count: people.length, sample: people.find((p) => p.name && p.name !== p.phone) ?? people[0] ?? null })
  } catch {
    return NextResponse.json({ error: 'Destinataires indisponibles' }, { status: 500 })
  }
}
