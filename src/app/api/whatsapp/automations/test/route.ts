import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireOrgMember } from '@/lib/auth/guard'
import { Graph } from '@/lib/automations/service'
import { simulate } from '@/lib/automations/simulate'
import { rateLimit } from '@/lib/rate-limit'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const ids = z.array(z.string()).max(20)
const values = z.record(z.string(), z.unknown())
const Body = Graph.extend({
  text: z.string().max(4000).default(''),
  memory: z.object({
    contact: z.object({ name: z.string().max(80), phone: z.string().max(20), tags: z.array(z.string()).max(50) }),
    variables: values,
    order: values.optional(),
    flowResponse: values.optional(),
  }),
  resume: z
    .object({ kind: z.enum(['delay', 'reply', 'flow_response']), nodeId: z.string(), nextNodeIds: ids, timeoutNodeIds: ids, saveAs: z.string().optional(), timedOut: z.boolean().optional(), answers: values.optional() })
    .optional(),
})

/** Plays the automation in the builder: nothing is sent, charged or called. */
export async function POST(request: NextRequest) {
  const g = await requireOrgMember(request, { minRole: 'MANAGER' })
  if (!g.ok) return g.response
  if (!(await rateLimit(`automation-test:${g.ctx.orgId}`, 200, 3600))) return NextResponse.json({ error: 'Trop d’essais. Réessayez dans une heure.' }, { status: 429 })
  const body = Body.safeParse(await request.json().catch(() => null))
  if (!body.success) return NextResponse.json({ error: 'Essai impossible : contenu non valide' }, { status: 400 })
  try {
    return NextResponse.json(await simulate({ organizationId: g.ctx.orgId, ...(body.data as any) }))
  } catch (e: any) {
    console.error('[Automations] simulation', e)
    return NextResponse.json({ error: 'Essai impossible. Réessayez.' }, { status: 500 })
  }
}
