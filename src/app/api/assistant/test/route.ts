import { NextResponse } from 'next/server'
import { z } from 'zod'
import { requireOrgMember } from '@/lib/auth/guard'
import { generateAnswer } from '@/lib/ai/assistant'
import { getAssistantSettings, resolveModelAccess } from '@/lib/ai/settings'
import { rateLimit } from '@/lib/rate-limit'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const Body = z.object({
  history: z.array(z.object({ role: z.enum(['user', 'assistant']), text: z.string().min(1).max(4000) })).min(1).max(20),
})

/** Tries the assistant from the settings page: no WhatsApp message, no order. */
export async function POST(request: Request) {
  const g = await requireOrgMember(request, { minRole: 'MANAGER' })
  if (!g.ok) return g.response
  if (!(await rateLimit(`assistant-test:${g.ctx.orgId}`, 60, 3600))) {
    return NextResponse.json({ error: 'Trop d’essais. Réessayez dans une heure.' }, { status: 429 })
  }
  const body = Body.safeParse(await request.json().catch(() => null))
  if (!body.success) return NextResponse.json({ error: 'Message invalide' }, { status: 400 })

  const settings = await getAssistantSettings(g.ctx.orgId)
  const access = settings && resolveModelAccess(settings)
  if (!settings || !access) return NextResponse.json({ error: 'Choisissez d’abord un service IA.' }, { status: 400 })
  try {
    const answer = await generateAnswer({
      organizationId: g.ctx.orgId,
      settings,
      access,
      history: body.data.history,
      customer: { name: 'Client test', phone: '237600000000' },
      dryRun: true,
    })
    return NextResponse.json({ text: answer.text, handoff: answer.handoff })
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Le service IA ne répond pas' }, { status: 422 })
  }
}
