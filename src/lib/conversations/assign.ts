import { after } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { replyWithAssistant } from '@/lib/ai/auto-reply'
import { formatPhone } from '@/lib/format'
import { tell } from '@/lib/push/send'
import { decrypt } from '@/lib/whatsapp/encryption'
import { getWhatsAppConfig } from '@/lib/whatsapp/config-resolver'
import { markAsRead } from '@/lib/whatsapp/meta-api'
import { getAssistantSettings, HUMAN_TAKEOVER_MS, resolveModelAccess } from '@/lib/ai/settings'

/** A member's user_id, the assistant, or nobody in particular */
export type Holder = 'assistant' | 'none' | (string & {})

/** Who answers in a conversation from now on. Throws a sentence the person can read. */
export async function holderChange(organizationId: string, to: Holder): Promise<Record<string, unknown>> {
  if (to === 'assistant') {
    const settings = await getAssistantSettings(organizationId)
    if (!settings || !resolveModelAccess(settings)) throw new Error('Réglez d’abord l’assistant : il lui faut un service IA.')
    return { assistant_assigned: true, assigned_user_id: null, assistant_paused_until: null }
  }
  if (to === 'none') {
    // Automatic replies would take it back at once: they wait, as after a human answer
    const settings = await getAssistantSettings(organizationId)
    return { assistant_assigned: false, assigned_user_id: null, assistant_paused_until: settings?.enabled ? new Date(Date.now() + HUMAN_TAKEOVER_MS).toISOString() : null }
  }
  const { data: member } = await supabaseAdmin.from('organization_members').select('user_id').eq('organization_id', organizationId).eq('user_id', to).neq('role', 'VIEWER').maybeSingle()
  if (!member) throw new Error('Cette personne ne peut pas répondre aux clients')
  return { assistant_assigned: false, assigned_user_id: to }
}

/** Given to the assistant while a customer is waiting: it answers now, not at the next message. */
export function answerIfWaiting(c: { id: string; organization_id: string; contact_id: string | null; contact_phone: string; phone_number_id: string | null; has_replied: boolean | null; status: string }) {
  if (c.has_replied || !c.contact_id || !c.phone_number_id || c.status === 'closed') return
  const { contact_id: contactId, phone_number_id: phoneNumberId } = c
  after(() =>
    replyWithAssistant({ organizationId: c.organization_id, conversationId: c.id, contactId, phoneNumberId, customerPhone: c.contact_phone, messageType: 'text' }).catch((e) => console.error('[Assistant] answer after assignment failed', e))
  )
}

/** The person who gets a conversation hears about it, unless they took it themselves. */
export async function tellHolder(c: { id: string; organization_id: string; assigned_user_id: string | null; contact_name: string | null; contact_phone: string }, by?: string) {
  if (!c.assigned_user_id || c.assigned_user_id === by) return
  await tell(
    c.organization_id,
    'turn',
    { title: 'Une conversation pour vous', body: c.contact_name || formatPhone(c.contact_phone), url: `/dashboard/inbox?c=${c.id}`, tag: c.id, quiet: true },
    { only: c.assigned_user_id }
  )
}

/** Blue ticks for the customer once someone has the conversation on screen. Meta marks the earlier messages too, within 30 days. */
export async function showRead(c: { id: string; organization_id: string; phone_number_id: string | null }) {
  const { data: last } = await supabaseAdmin
    .from('messages')
    .select('wamid')
    .eq('conversation_id', c.id)
    .eq('direction', 'inbound')
    .not('wamid', 'is', null)
    .gt('created_at', new Date(Date.now() - 30 * 86_400_000).toISOString())
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (!last?.wamid || !c.phone_number_id) return
  const config: any = await getWhatsAppConfig({ organizationId: c.organization_id, phoneNumberId: c.phone_number_id, select: 'access_token_encrypted, phone_number_id' })
  if (!config?.access_token_encrypted) return
  await markAsRead({ phoneNumberId: config.phone_number_id, accessToken: decrypt(config.access_token_encrypted), messageId: last.wamid })
}
