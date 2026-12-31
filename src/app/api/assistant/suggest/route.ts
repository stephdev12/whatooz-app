import { NextResponse } from 'next/server'
import { z } from 'zod'
import { requireOrgMember } from '@/lib/auth/guard'
import { formatPhone } from '@/lib/format'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { generateAnswer } from '@/lib/ai/assistant'
import { readHistory } from '@/lib/ai/history'
import { getAssistantSettings, resolveModelAccess } from '@/lib/ai/settings'
import { rateLimit } from '@/lib/rate-limit'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Drafts the next answer of a conversation. The person reads it, edits it, sends it. */
export async function POST(request: Request) {
  const g = await requireOrgMember(request, { minRole: 'AGENT' })
  if (!g.ok) return g.response
  const body = z.object({ conversationId: z.string().uuid() }).safeParse(await request.json().catch(() => null))
  if (!body.success) return NextResponse.json({ error: 'Demande invalide' }, { status: 400 })
  if (!(await rateLimit(`assistant-suggest:${g.ctx.orgId}`, 200, 3600))) {
    return NextResponse.json({ error: 'Trop de suggestions. Réessayez dans une heure.' }, { status: 429 })
  }

  const settings = await getAssistantSettings(g.ctx.orgId)
  const access = settings && resolveModelAccess(settings)
  if (!settings || !access) return NextResponse.json({ error: 'L’assistant n’est pas encore réglé.', code: 'assistant_not_ready' }, { status: 409 })

  const { data: conversation } = await supabaseAdmin
    .from('conversations')
    .select('contact_name, contact_phone')
    .eq('id', body.data.conversationId)
    .eq('organization_id', g.ctx.orgId)
    .maybeSingle()
  if (!conversation) return NextResponse.json({ error: 'Conversation introuvable' }, { status: 404 })
  const { history } = await readHistory(body.data.conversationId)
  if (!history.length) return NextResponse.json({ error: 'Le client n’a pas encore écrit.' }, { status: 400 })

  try {
    const answer = await generateAnswer({
      organizationId: g.ctx.orgId,
      settings,
      access,
      history,
      customer: { name: conversation.contact_name || formatPhone(conversation.contact_phone), phone: formatPhone(conversation.contact_phone) },
      dryRun: true,
    })
    await supabaseAdmin.from('ai_usage').insert({
      organization_id: g.ctx.orgId,
      conversation_id: body.data.conversationId,
      model: access.model,
      input_tokens: answer.inputTokens,
      output_tokens: answer.outputTokens,
      tool_calls: answer.toolCalls,
    })
    if (!answer.text) return NextResponse.json({ error: answer.handoff || 'Pas de suggestion pour ce message.' }, { status: 422 })
    return NextResponse.json({ text: answer.text })
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Le service IA ne répond pas' }, { status: 422 })
  }
}
