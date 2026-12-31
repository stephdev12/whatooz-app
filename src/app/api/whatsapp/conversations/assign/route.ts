import { after, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireOrgMember } from '@/lib/auth/guard'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { answerIfWaiting, holderChange, showRead, tellHolder } from '@/lib/conversations/assign'

export const dynamic = 'force-dynamic'

const Body = z.object({
  conversationId: z.string().uuid(),
  holder: z.union([z.string().uuid(), z.enum(['assistant', 'none'])]).optional(),
  status: z.enum(['open', 'pending', 'closed']).optional(),
  contactName: z.string().trim().min(1).max(120).optional(),
  read: z.boolean().optional(),
})

/** PATCH — state of a conversation: who answers, open or closed, read. */
export async function PATCH(request: Request) {
  const g = await requireOrgMember(request, { minRole: 'AGENT' })
  if (!g.ok) return g.response
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Demande invalide' }, { status: 400 })
  const { conversationId, holder, status, contactName, read } = parsed.data

  let patch: Record<string, unknown> = {}
  if (holder) {
    try {
      patch = await holderChange(g.ctx.orgId, holder)
    } catch (e: any) {
      return NextResponse.json({ error: e.message }, { status: 400 })
    }
  }
  if (status) patch.status = status
  if (contactName) patch.contact_name = contactName
  if (read) patch.unread_count = 0
  if (!Object.keys(patch).length) return NextResponse.json({ error: 'Rien à modifier' }, { status: 400 })

  const { data: conversation, error } = await supabaseAdmin
    .from('conversations')
    .update(read && Object.keys(patch).length === 1 ? patch : { ...patch, updated_at: new Date().toISOString() })
    .eq('id', conversationId)
    .eq('organization_id', g.ctx.orgId)
    .select('*')
    .maybeSingle()
  if (error) return NextResponse.json({ error: 'Modification refusée' }, { status: 500 })
  if (!conversation) return NextResponse.json({ error: 'Conversation introuvable' }, { status: 404 })

  if (holder === 'assistant') answerIfWaiting(conversation)
  else if (holder) after(() => tellHolder(conversation, g.ctx.user.id))
  if (read) after(() => showRead(conversation).catch((e) => console.error('[WhatsApp] read receipt failed', e)))
  if (contactName && conversation.contact_id) {
    await supabaseAdmin.from('contacts').update({ name: contactName }).eq('id', conversation.contact_id).eq('organization_id', g.ctx.orgId)
  }
  return NextResponse.json({ conversation })
}
