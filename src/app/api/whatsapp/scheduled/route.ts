import { NextResponse } from 'next/server'
import { z } from 'zod'
import { requireOrgMember } from '@/lib/auth/guard'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { isWindowOpen } from '@/lib/whatsapp/outbound'

export const dynamic = 'force-dynamic'

const Plan = z.object({
  conversationId: z.string().uuid(),
  text: z.string().trim().min(1).max(4096),
  sendAt: z.string().datetime({ offset: true }),
})

/** POST — plans a message of a conversation. */
export async function POST(request: Request) {
  const g = await requireOrgMember(request, { minRole: 'AGENT' })
  if (!g.ok) return g.response
  const body = Plan.safeParse(await request.json().catch(() => null))
  if (!body.success) return NextResponse.json({ error: 'Message ou date invalide' }, { status: 400 })
  const { conversationId, text, sendAt } = body.data
  const at = Date.parse(sendAt)
  if (at < Date.now()) return NextResponse.json({ error: 'Choisissez une heure à venir' }, { status: 400 })

  const { data: conversation } = await supabaseAdmin
    .from('conversations')
    .select('last_customer_message_at')
    .eq('id', conversationId)
    .eq('organization_id', g.ctx.orgId)
    .maybeSingle()
  if (!conversation) return NextResponse.json({ error: 'Conversation introuvable' }, { status: 404 })
  if (!isWindowOpen(conversation.last_customer_message_at, at)) {
    return NextResponse.json({ error: 'WhatsApp n’accepte un message libre que dans les 24 h après le dernier message du client.' }, { status: 400 })
  }

  const { data: scheduled, error } = await supabaseAdmin
    .from('scheduled_messages')
    .insert({ organization_id: g.ctx.orgId, conversation_id: conversationId, content_text: text, send_at: new Date(at).toISOString(), created_by: g.ctx.user.id })
    .select('id, content_text, send_at, status, error_message')
    .single()
  if (error) return NextResponse.json({ error: 'Programmation refusée' }, { status: 500 })
  return NextResponse.json({ scheduled })
}

/** DELETE ?id= — cancels a planned message that has not left yet. */
export async function DELETE(request: Request) {
  const g = await requireOrgMember(request, { minRole: 'AGENT' })
  if (!g.ok) return g.response
  const id = z.string().uuid().safeParse(new URL(request.url).searchParams.get('id'))
  if (!id.success) return NextResponse.json({ error: 'Message introuvable' }, { status: 404 })
  const { data } = await supabaseAdmin
    .from('scheduled_messages')
    .delete()
    .eq('id', id.data)
    .eq('organization_id', g.ctx.orgId)
    .in('status', ['scheduled', 'failed'])
    .select('id')
  if (!data?.length) return NextResponse.json({ error: 'Ce message est déjà parti' }, { status: 409 })
  return NextResponse.json({ ok: true })
}
