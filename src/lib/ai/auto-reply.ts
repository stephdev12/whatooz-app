import { supabaseAdmin } from '@/lib/supabase/admin'
import { decrypt } from '@/lib/whatsapp/encryption'
import { getWhatsAppConfig } from '@/lib/whatsapp/config-resolver'
import { markAsTyping, sendTextMessage } from '@/lib/whatsapp/meta-api'
import { recordOutbound } from '@/lib/whatsapp/outbound'
import { rateLimit } from '@/lib/rate-limit'
import { generateAnswer } from './assistant'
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
  if (!input.force) {
    if (!settings.enabled) return { sent: false, reason: 'Assistant désactivé' }
    if (settings.active_when === 'outside_hours' && !isOutsideHours(settings)) return { sent: false, reason: 'Heures d’ouverture' }
  }
  const access = resolveModelAccess(settings)
  if (!access) return { sent: false, reason: 'Assistant sans clé ou sans modèle' }

  const readState = async () => {
    const [{ data: conv }, { data: recent }] = await Promise.all([
      supabaseAdmin
        .from('conversations')
        .select('contact_name, assistant_paused_until')
        .eq('id', conversationId)
        .eq('organization_id', organizationId)
        .maybeSingle(),
      supabaseAdmin
        .from('messages')
        .select('id, direction, content_text, message_type')
        .eq('conversation_id', conversationId)
        .order('created_at', { ascending: false })
        .limit(20),
    ])
    return { conv, recent: recent ?? [] }
  }

  const before = await readState()
  const paused = before.conv?.assistant_paused_until && Date.parse(before.conv.assistant_paused_until) > Date.now()
  if (!before.conv || paused) return { sent: false, reason: 'Conversation prise en charge par l’équipe' }
  const lastInbound = before.recent.find((m) => m.direction === 'inbound')?.id

  if (!input.force) await new Promise((r) => setTimeout(r, GROUPING_MS))
  const { conv, recent } = await readState()
  // A newer message arrived: its own turn will answer everything
  if (recent.find((m) => m.direction === 'inbound')?.id !== lastInbound) return { sent: false, reason: 'Message plus récent' }
  if (!(await rateLimit(`assistant:${conversationId}`, MAX_PER_HOUR, 3600))) {
    return { sent: false, reason: 'Trop de réponses en une heure dans cette conversation' }
  }

  const config: any = await getWhatsAppConfig({ organizationId, phoneNumberId: input.phoneNumberId })
  if (!config?.access_token_encrypted) return { sent: false, reason: 'Aucun numéro WhatsApp connecté' }
  const accessToken = decrypt(config.access_token_encrypted)
  const phoneNumberId = config.phone_number_id as string
  await markAsTyping({ phoneNumberId, accessToken, to: input.customerPhone }).catch(() => undefined)

  const history = recent
    .reverse()
    .filter((m) => m.content_text)
    .map((m) => ({ role: m.direction === 'inbound' ? ('user' as const) : ('assistant' as const), text: m.content_text as string }))
  while (history.length && history[0].role !== 'user') history.shift()
  if (!history.length) return { sent: false, reason: 'Aucun message du client' }

  let answer
  try {
    answer = await generateAnswer({
      organizationId,
      settings,
      access,
      history,
      customer: { name: conv?.contact_name || input.customerPhone, phone: input.customerPhone },
      extraInstructions: input.instructions,
    })
  } catch (e: any) {
    const reason = String(e?.message || 'Le service IA ne répond pas').slice(0, 300)
    await supabaseAdmin.from('assistant_settings').update({ last_error: reason }).eq('organization_id', organizationId)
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
      .update({ assistant_paused_until: new Date(Date.now() + HUMAN_TAKEOVER_MS).toISOString(), priority: 'high' })
      .eq('id', conversationId)
    await supabaseAdmin
      .from('contact_notes')
      .insert({ contact_id: input.contactId, organization_id: organizationId, note_text: `Assistant : ${answer.handoff}` })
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
  return { sent: true, text }
}
