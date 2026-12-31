import { supabaseAdmin } from '@/lib/supabase/admin'
import { decrypt } from '@/lib/whatsapp/encryption'
import { getWhatsAppConfig } from '@/lib/whatsapp/config-resolver'
import { formatPhone } from '@/lib/format'
import { markAsTyping, sendTextMessage } from '@/lib/whatsapp/meta-api'
import { recordOutbound } from '@/lib/whatsapp/outbound'
import { tell } from '@/lib/push/send'
import { rateLimit } from '@/lib/rate-limit'
import { generateAnswer } from './assistant'
import { readHistory } from './history'
import { getAssistantSettings, HUMAN_TAKEOVER_MS, isOutsideHours, resolveModelAccess } from './settings'

export interface AutoReplyInput {
  organizationId: string
  conversationId: string
  contactId: string
  phoneNumberId: string
  customerPhone: string
  messageType: string
  instructions?: string
  /** Called from an automation: answers even when automatic replies are off. */
  force?: boolean
}

type AutoReplyResult = { sent: true; text: string } | { sent: false; reason: string }

/** People often write in several messages: wait a moment and answer them together. */
const GROUPING_MS = 4000
/** Beyond this, another bot is probably on the other side. */
const MAX_PER_HOUR = 25

export async function replyWithAssistant(input: AutoReplyInput): Promise<AutoReplyResult> {
  const { organizationId, conversationId } = input
  const settings = await getAssistantSettings(organizationId)
  if (!settings) return { sent: false, reason: 'Assistant non configuré' }
  const access = resolveModelAccess(settings)
  if (!access) return { sent: false, reason: 'Assistant sans clé ou sans modèle' }

  const readState = async () => {
    const [{ data: conv }, turns] = await Promise.all([
      supabaseAdmin
        .from('conversations')
        .select('contact_name, assistant_paused_until, assistant_assigned, assigned_user_id')
        .eq('id', conversationId)
        .eq('organization_id', organizationId)
        .maybeSingle(),
      readHistory(conversationId),
    ])
    return { conv, ...turns }
  }

  /** Why the assistant stays silent here, or nothing */
  const silent = (conv: Awaited<ReturnType<typeof readState>>['conv']) => {
    if (!conv || (conv.assistant_paused_until && Date.parse(conv.assistant_paused_until) > Date.now())) return 'Conversation prise en charge par l’équipe'
    if (input.force) return
    if (conv.assigned_user_id) return 'Conversation confiée à une personne'
    // Given to the assistant by name: it answers whatever the general settings
    if (conv.assistant_assigned) return
    if (!settings.enabled) return 'Assistant désactivé'
    if (settings.active_when === 'outside_hours' && !isOutsideHours(settings)) return 'Heures d’ouverture'
  }

  const before = await readState()
  const quiet = silent(before.conv)
  if (quiet) return { sent: false, reason: quiet }

  if (!input.force) await new Promise((r) => setTimeout(r, GROUPING_MS))
  const { conv, history, lastInboundId, lastInboundWamid } = await readState()
  const taken = silent(conv)
  if (taken) return { sent: false, reason: taken }
  // A newer message arrived: its own turn will answer everything
  if (lastInboundId !== before.lastInboundId) return { sent: false, reason: 'Message plus récent' }
  if (!(await rateLimit(`assistant:${conversationId}`, MAX_PER_HOUR, 3600))) {
    return { sent: false, reason: 'Trop de réponses en une heure dans cette conversation' }
  }

  const config: any = await getWhatsAppConfig({ organizationId, phoneNumberId: input.phoneNumberId })
  if (!config?.access_token_encrypted) return { sent: false, reason: 'Aucun numéro WhatsApp connecté' }
  const accessToken = decrypt(config.access_token_encrypted)
  const phoneNumberId = config.phone_number_id as string
  if (!history.length) return { sent: false, reason: 'Aucun message du client' }
  if (lastInboundWamid) await markAsTyping({ phoneNumberId, accessToken, messageId: lastInboundWamid }).catch(() => undefined)

  let answer
  try {
    answer = await generateAnswer({
      organizationId,
      settings,
      access,
      history,
      customer: { name: conv?.contact_name || formatPhone(input.customerPhone), phone: formatPhone(input.customerPhone) },
      extraInstructions: input.instructions,
    })
  } catch (e: any) {
    const reason = String(e?.message || 'Le service IA ne répond pas').slice(0, 300)
    await supabaseAdmin.from('assistant_settings').update({ last_error: reason }).eq('organization_id', organizationId)
    // Said once, when it stops working: the next failures are the same news
    if (!settings.last_error) await tell(organizationId, 'alert', { title: 'L’assistant ne répond plus', body: reason, url: '/dashboard/assistant', tag: `assistant-${organizationId}` })
    return { sent: false, reason }
  }

  await supabaseAdmin.from('ai_usage').insert({
    organization_id: organizationId,
    conversation_id: conversationId,
    model: access.model,
    input_tokens: answer.inputTokens,
    output_tokens: answer.outputTokens,
    tool_calls: answer.toolCalls,
  })
  if (settings.last_error) await supabaseAdmin.from('assistant_settings').update({ last_error: null }).eq('organization_id', organizationId)

  if (answer.handoff) {
    await supabaseAdmin
      .from('conversations')
      .update({ assistant_paused_until: new Date(Date.now() + HUMAN_TAKEOVER_MS).toISOString(), assistant_assigned: false, priority: 'high' })
      .eq('id', conversationId)
    await supabaseAdmin
      .from('contact_notes')
      .insert({ contact_id: input.contactId, organization_id: organizationId, note_text: `Assistant : ${answer.handoff}` })
    await tell(organizationId, 'turn', {
      title: `${conv?.contact_name || formatPhone(input.customerPhone)} attend une personne`,
      body: answer.handoff,
      url: `/dashboard/inbox?c=${conversationId}`,
      tag: conversationId,
    })
  }
  const text = answer.text || (answer.handoff ? 'Je transmets à l’équipe, une personne vous répond très vite.' : '')
  if (!text) return { sent: false, reason: 'Réponse vide' }

  const sent = await sendTextMessage({ phoneNumberId, accessToken, to: input.customerPhone, text })
  await recordOutbound({
    organizationId,
    conversationId,
    phoneNumberId,
    to: input.customerPhone,
    type: 'text',
    text,
    wamid: sent.messageId,
    sentBy: 'assistant',
  })
  // Someone still has to answer: it stays in the list of conversations to answer
  if (answer.handoff) await supabaseAdmin.from('conversations').update({ has_replied: false }).eq('id', conversationId)
  return { sent: true, text }
}
