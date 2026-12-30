import { NextResponse } from 'next/server'
import { z } from 'zod'
import { requireOrgMember } from '@/lib/auth/guard'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { HUMAN_TAKEOVER_MS } from '@/lib/ai/settings'

export const dynamic = 'force-dynamic'

const Body = z.object({
  conversationId: z.string().uuid(),
  assignedUserId: z.union([z.string().uuid(), z.literal('unassigned')]).nullish(),
  status: z.enum(['open', 'pending', 'closed']).optional(),
  contactName: z.string().trim().min(1).max(120).optional(),
  read: z.boolean().optional(),
  assistantPaused: z.boolean().optional(),
})

/** PATCH — state of a conversation: who follows it, open or closed, read, assistant on hold. */
export async function PATCH(request: Request) {
  const g = await requireOrgMember(request, { minRole: 'AGENT' })
  if (!g.ok) return g.response
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Demande invalide' }, { status: 400 })
  const { conversationId, assignedUserId, status, contactName, read, assistantPaused } = parsed.data

  const patch: Record<string, unknown> = {}
  if (assignedUserId !== undefined) {
    const userId = assignedUserId === 'unassigned' ? null : assignedUserId
    if (userId) {
      const { data: member } = await supabaseAdmin.from('organization_members').select('user_id').eq('organization_id', g.ctx.orgId).eq('user_id', userId).maybeSingle()
      if (!member) return NextResponse.json({ error: 'Cette personne ne fait pas partie de l’équipe' }, { status: 400 })
    }
    patch.assigned_user_id = userId
  }
  if (status) patch.status = status
  if (contactName) patch.contact_name = contactName
  if (read) patch.unread_count = 0
  if (assistantPaused !== undefined) {
    patch.assistant_paused_until = assistantPaused ? new Date(Date.now() + HUMAN_TAKEOVER_MS).toISOString() : null
  }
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

  if (contactName && conversation.contact_id) {
    await supabaseAdmin.from('contacts').update({ name: contactName }).eq('id', conversation.contact_id).eq('organization_id', g.ctx.orgId)
  }
  return NextResponse.json({ conversation })
}
