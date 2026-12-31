import { supabaseAdmin } from '@/lib/supabase/admin'
import { decrypt } from '@/lib/whatsapp/encryption'
import { getWhatsAppConfig } from '@/lib/whatsapp/config-resolver'
import { startRun, resumeFromIncoming } from '@/lib/automations/runtime'
import { getSubscriptionState } from '@/lib/quota'
import { replyWithAssistant } from '@/lib/ai/auto-reply'
import type { WorkflowExecutionContext } from '@/components/automations/builder/types'
import { matchesKeywords, optOutIntent, type InboundMessage } from './parse'
import type { StoredMessage } from './store'

async function matchesFlow(expectedId: string | null | undefined, m: InboundMessage, organizationId: string) {
  if (!m.flowResponse) return false
  if (!expectedId) return true
  if (!m.flowToken) return false
  let expected = String(expectedId)
  // The trigger may hold the local flow id (uuid) or the Meta flow id
  if (/^[0-9a-f-]{36}$/i.test(expected)) {
    const { data } = await supabaseAdmin
      .from('whatsapp_flows')
      .select('meta_flow_id')
      .eq('id', expected)
      .eq('organization_id', organizationId)
      .maybeSingle()
    expected = data?.meta_flow_id || expected
  }
  return m.flowToken.startsWith(expected)
}

/** Starts the first automation whose trigger matches. Returns true when one ran. */
async function runAutomations(stored: StoredMessage, m: InboundMessage) {
  const { organizationId, phoneNumberId } = stored
  const { data: automations } = await supabaseAdmin
    .from('automations')
    .select('*')
    .eq('organization_id', organizationId)
    .eq('is_active', true)
    .order('created_at')
  if (!automations?.length) return false

  const config: any = await getWhatsAppConfig({
    organizationId,
    phoneNumberId,
    select: 'access_token_encrypted, phone_number_id, waba_id',
  })
  if (!config?.access_token_encrypted) return false
  const accessToken = decrypt(config.access_token_encrypted)

  // A word that matches wins over "any message"
  const anyMessage = (a: any) => {
    const t = Array.isArray(a.nodes) ? a.nodes.find((n: any) => n.type === 'triggerNode')?.data : null
    return (t?.triggerType || a.trigger_type) === 'keyword' && !(t?.triggerValue ?? a.trigger_value)?.trim()
  }
  for (const auto of [...automations.filter((a) => !anyMessage(a)), ...automations.filter(anyMessage)]) {
    if (auto.phone_number_id && auto.phone_number_id !== phoneNumberId) continue
    const trigger = Array.isArray(auto.nodes) ? auto.nodes.find((n: any) => n.type === 'triggerNode')?.data : null
    const type = trigger?.triggerType || auto.trigger_type || 'keyword'
    const value = trigger?.triggerValue !== undefined ? trigger.triggerValue : auto.trigger_value

    const matches =
      (type === 'keyword' && matchesKeywords(m.text, value)) ||
      (type === 'first_message' && stored.isFirstMessage) ||
      (type === 'flow_completed' && (await matchesFlow(value, m, organizationId))) ||
      (type === 'order_created' && m.type === 'order')
    if (!matches) continue

    const context: WorkflowExecutionContext = {
      automationId: auto.id,
      organizationId,
      conversationId: stored.conversationId,
      contact: { id: stored.contactId, phone: stored.customer.phone, name: stored.customer.name },
      message: { id: m.wamid, text: m.text },
      flowResponse: m.flowResponse || undefined,
      order: stored.orderId ? { id: stored.orderId } : undefined,
      steps: {},
      logs: [],
    }
    const result = await startRun(auto, context, { accessToken, phoneNumberId, wabaId: config.waba_id }, { triggerType: type })
    if (result.logs.length > 0) return true
  }
  return false
}

/** What happens after a customer message is stored: resume a run, else automations, else the assistant. */
export async function reactToMessage(stored: StoredMessage, m: InboundMessage) {
  if (m.isEcho) return
  if (optOutIntent(m.text)) return

  // Trial over / no paid plan: messages are stored but nothing runs
  const subscription = await getSubscriptionState(stored.organizationId).catch(() => null)
  if (subscription?.locked) return

  try {
    const consumed = await resumeFromIncoming({
      conversationId: stored.conversationId,
      text: m.text,
      flowToken: m.flowToken,
      flowResponse: m.flowResponse,
      message: { id: m.wamid, text: m.text, type: m.type },
      tapped: m.choiceId && m.contextWamid ? { choiceId: m.choiceId, wamid: m.contextWamid } : undefined,
    })
    if (consumed) return
  } catch (e) {
    console.error('[Webhook] workflow resume failed', e)
  }

  try {
    if (await runAutomations(stored, m)) return
  } catch (e) {
    console.error('[Webhook] automation failed', e)
  }

  try {
    await replyWithAssistant({
      organizationId: stored.organizationId,
      conversationId: stored.conversationId,
      contactId: stored.contactId,
      phoneNumberId: stored.phoneNumberId,
      customerPhone: stored.customer.phone,
      messageType: m.type,
    })
  } catch (e) {
    console.error('[Webhook] assistant failed', e)
  }
}
