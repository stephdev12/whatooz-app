import { holderChange, tellHolder } from '@/lib/conversations/assign'
import { supabaseAdmin } from '@/lib/supabase/admin'
import {
  sendTextMessage,
  sendTemplateMessage,
  sendFlowMessage,
  sendProductMessage,
  sendProductCarousel,
  sendProductListMessage,
  sendCatalogMessage,
  sendChoices,
} from '@/lib/whatsapp/meta-api'
import { BuilderNode, BuilderEdge, WorkflowExecutionContext } from '@/components/automations/builder/types'
import { createOrderPayment } from '@/lib/payments/order-payment'
import { safeFetch } from '@/lib/net/safe-fetch'
import { recordOutbound } from '@/lib/whatsapp/outbound'
import { replyWithAssistant } from '@/lib/ai/auto-reply'
import { resolveTemplate } from '@/lib/campaigns/send'
import { buildTemplateComponents, missingFields, renderTemplate, type Filling } from '@/lib/templates/fill'
import { eventSlot, notionId, notionProperties } from '@/lib/integrations/shapes'
import { choicesOf, paymentAmount, productIds } from './blocks'
import {
  getGoogleAccessToken,
  parseSpreadsheetId,
  appendRowByHeaders,
  readRows,
  updateRowByMatch,
} from '@/lib/integrations/google'
import { siteUrl } from '@/lib/site'
import { openingOf } from '@/lib/whatsapp/flows/code'

export interface WorkflowEngineConfig {
  accessToken: string
  phoneNumberId: string
  wabaId?: string
}

/**
 * Replace template variables formatted as {{ path.to.var }} with context values.
 * Supports:
 * - {{ contact.name }}, {{ contact.phone }}, {{ contact.id }}
 * - {{ message.text }}, {{ message.id }}
 * - {{ flow.response.FIELD_NAME }}, {{ flow.FIELD_NAME }}
 * - {{ amount }}, {{ payment_amount }}, {{ montant }}, {{ total }}
 * - {{ payment_url }}, {{ checkout_url }}, {{ lien_paiement }}
 * - {{ order.id }}, {{ order.total }}, {{ order.total_amount }}
 * - {{ steps.NODE_ID.FIELD }}
 * - {{ variables.VAR_NAME }} or direct {{ VAR_NAME }}
 * - {{ now }}, {{ date }}, {{ time }}
 */
/** A value put in a sentence: lists are read out, files by their name */
const written = (v: unknown): string =>
  Array.isArray(v) ? v.map(written).join(', ') : v && typeof v === 'object' ? String((v as any).file_name ?? (v as any).title ?? (v as any).name ?? JSON.stringify(v)) : String(v)

export function interpolateVariables(text: string, context: WorkflowExecutionContext): string {
  if (!text || typeof text !== 'string') return text

  return text.replace(/\{\{\s*([^}]+)\s*\}\}/g, (match, expression) => {
    const trimmed = expression.trim()

    // 1. Direct helpers
    if (trimmed === 'contact.name') return context.contact?.name || ''
    if (trimmed === 'contact.first_name') return context.contact?.name?.trim().split(/\s+/)[0] || ''
    if (trimmed === 'contact.phone') return context.contact?.phone || ''
    if (trimmed === 'contact.id') return context.contact?.id || ''
    if (trimmed === 'message.text') return context.message?.text || ''
    if (trimmed === 'message.id') return context.message?.id || ''
    if (trimmed === 'now') return new Date().toISOString()
    if (trimmed === 'date') return new Date().toLocaleDateString('fr-FR')
    if (trimmed === 'time') return new Date().toLocaleTimeString('fr-FR')

    // Amount & payment aliases: {{ amount }}, {{ payment_amount }}, {{ montant }}, {{ total }}
    if (trimmed === 'amount' || trimmed === 'payment_amount' || trimmed === 'montant' || trimmed === 'total') {
      const amt =
        context.variables?.amount ??
        context.variables?.payment_amount ??
        context.variables?.montant ??
        context.variables?.total ??
        context.order?.total_amount ??
        context.order?.total ??
        context.flowResponse?.amount ??
        context.flowResponse?.montant ??
        context.flowResponse?.total
      if (amt !== undefined && amt !== null && amt !== '') return String(amt)
      return ''
    }

    // Payment URLs: {{ payment_url }}, {{ checkout_url }}, {{ lien_paiement }}
    if (trimmed === 'payment_url' || trimmed === 'checkout_url' || trimmed === 'lien_paiement') {
      const url = context.variables?.payment_url ?? context.variables?.checkout_url
      if (url) return String(url)
      return ''
    }

    // 2. Flow response variables: {{ flow.response.some_key }} or {{ flow.some_key }}
    if (trimmed.startsWith('flow.response.') && context.flowResponse) {
      const key = trimmed.replace('flow.response.', '').trim()
      const val = context.flowResponse[key]
      return val !== undefined && val !== null ? written(val) : ''
    }
    if (trimmed.startsWith('flow.') && context.flowResponse) {
      const key = trimmed.replace('flow.', '').trim()
      const val = context.flowResponse[key]
      if (val !== undefined && val !== null) return written(val)
    }

    // 3. Step execution results: {{ steps.NODE_ID.some_key }}
    if (trimmed.startsWith('steps.') && context.steps) {
      const path = trimmed.replace('steps.', '').split('.')
      let curr: any = context.steps
      for (const p of path) {
        if (!curr || typeof curr !== 'object') return ''
        curr = curr[p]
      }
      return curr !== undefined && curr !== null ? written(curr) : ''
    }

    // 4. Custom context variables: {{ variables.some_key }}
    if (trimmed.startsWith('variables.') && context.variables) {
      const key = trimmed.replace('variables.', '').trim()
      const val = context.variables[key]
      return val !== undefined && val !== null ? written(val) : ''
    }

    // 5. Direct variable lookup without prefix (from variables, flowResponse or order)
    if (context.variables && trimmed in context.variables) {
      const val = context.variables[trimmed]
      if (val !== undefined && val !== null) return written(val)
    }
    if (context.flowResponse && trimmed in context.flowResponse) {
      const val = context.flowResponse[trimmed]
      if (val !== undefined && val !== null) return written(val)
    }
    if (context.order && trimmed in context.order) {
      const val = context.order[trimmed]
      if (val !== undefined && val !== null) return written(val)
    }

    // 6. Fallback: search in context directly
    const parts = trimmed.split('.')
    let current: any = context
    for (const part of parts) {
      if (current === undefined || current === null) break
      current = current[part]
    }
    if (current !== undefined && current !== null && typeof current !== 'object') {
      return written(current)
    }

    return match
  })
}

/** What a payment link must collect: what the step says, else the order, else the form. */
export function resolveAmount(data: any, context: WorkflowExecutionContext): number {
  const asked = interpolateVariables(String(paymentAmount(data) ?? ''), context)
  const raw = asked.trim() || context.order?.total_amount || context.order?.total || context.flowResponse?.montant || context.flowResponse?.amount || context.variables?.amount || ''
  // "12 500 FCFA", "12.500" and "12500" are the same amount; FCFA has no cents
  return parseFloat(String(raw).replace(/[^\d.,-]/g, '').replace(/[.,](?=\d{3}(\D|$))/g, '').replace(',', '.'))
}

/**
 * Evaluate condition node against execution context.
 */
export function evaluateCondition(node: BuilderNode, context: WorkflowExecutionContext): boolean {
  const data = node.data as any
  const field = (data.conditionField || 'message.text').trim()
  const operator = data.conditionType || 'equals'
  const expectedValue = String(data.conditionValue || '').trim()

  // Resolve actual value
  let actualValue = ''
  if (field === 'message.text') {
    actualValue = context.message?.text || ''
  } else if (field === 'contact.name') {
    actualValue = context.contact?.name || ''
  } else if (field === 'contact.phone') {
    actualValue = context.contact?.phone || ''
  } else if (field.startsWith('flow.response.') && context.flowResponse) {
    const key = field.replace('flow.response.', '')
    actualValue = context.flowResponse[key] ?? ''
  } else if (field === 'tag') {
    const has = (context.contact?.tags ?? []).some((t) => t.trim().toLowerCase() === expectedValue.toLowerCase())
    if (['equals', 'contains'].includes(operator)) return has
    if (['not_equals', 'not_contains'].includes(operator)) return !has
    actualValue = (context.contact?.tags ?? []).join(',')
  } else if (field === 'contact.first_name' || field === 'amount' || field === 'order.total') {
    actualValue = interpolateVariables(`{{ ${field} }}`, context)
  } else {
    // Nested path traversal in context
    const parts = field.split('.')
    let curr: any = context
    for (const p of parts) {
      if (!curr) break
      curr = curr[p]
    }
    actualValue = curr !== undefined && curr !== null ? String(curr) : ''
  }

  const actualNormalized = String(actualValue).trim().toLowerCase()
  const expectedNormalized = expectedValue.toLowerCase()

  switch (operator) {
    case 'equals':
      return actualNormalized === expectedNormalized
    case 'not_equals':
      return actualNormalized !== expectedNormalized
    case 'contains':
      return actualNormalized.includes(expectedNormalized)
    case 'not_contains':
      return !actualNormalized.includes(expectedNormalized)
    case 'starts_with':
      return actualNormalized.startsWith(expectedNormalized)
    case 'ends_with':
      return actualNormalized.endsWith(expectedNormalized)
    case 'greater_than':
      return parseFloat(actualValue) > parseFloat(expectedValue)
    case 'less_than':
      return parseFloat(actualValue) < parseFloat(expectedValue)
    case 'exists':
    case 'not_empty':
      return actualValue !== '' && actualValue !== undefined && actualValue !== null
    case 'empty':
      return actualValue === '' || actualValue === undefined || actualValue === null
    default:
      return actualNormalized === expectedNormalized
  }
}

/**
 * Execute a single Action Node.
 */
export async function executeActionNode(
  node: BuilderNode,
  context: WorkflowExecutionContext,
  config: WorkflowEngineConfig
): Promise<any> {
  const data = node.data as any
  const actionType = data.actionType
  const payload = data.actionPayload || {}
  const recipientPhone = context.contact?.phone || ''

  const whatsappActions = [
    'send_message',
    'send_template',
    'send_flow',
    'send_product',
    'send_product_list',
    'send_product_carousel',
    'send_catalog',
  ]

  if (whatsappActions.includes(actionType) && !recipientPhone) {
    throw new Error('Numéro du client inconnu')
  }

    switch (actionType) {
    case 'send_message': {
      const rawText = payload.text || data.text || ''
      const text = interpolateVariables(rawText, context)
      if (!text.trim()) {
        console.warn(`[Workflow Engine] Message text is empty for node ${node.id}`)
        return { skipped: true, reason: 'Empty text' }
      }

      const res = await sendTextMessage({
        phoneNumberId: config.phoneNumberId,
        accessToken: config.accessToken,
        to: recipientPhone,
        text,
      })

      // Also record message in database conversation if available
      try {
        await logOutboundMessage(context, text, 'text', res.messageId)
      } catch (err) {
        console.error('[Workflow Engine] Failed to log outbound message in DB:', err)
      }

      return res
    }

    case 'send_choices': {
      const text = interpolateVariables(payload.text || '', context).trim()
      const choices = choicesOf(data).filter((c) => c.label.trim())
      if (!text || !choices.length) throw new Error('Écrivez la question et ses choix')
      const res = await sendChoices({ phoneNumberId: config.phoneNumberId, accessToken: config.accessToken, to: recipientPhone, bodyText: text, button: payload.button, choices })
      await logOutboundMessage(context, `${text}\n\n${choices.map((c) => `• ${c.label.trim()}`).join('\n')}`, 'text', res.messageId).catch((err) => console.error('[Workflow Engine] log failed', err))
      return res
    }

    case 'send_template': {
      const templateName = payload.template_name || payload.templateName || data.templateId || data.templateName
      const languageCode = payload.language_code || payload.languageCode || data.actionLanguage || 'fr'

      if (!templateName) {
        throw new Error('Choisissez un modèle')
      }

      const sheet = await resolveTemplate(context.organizationId, { templateName, languageCode }, config.wabaId ?? null, config.accessToken)
      const person = { id: context.contact.id, name: context.contact.name, phone: recipientPhone }
      const filling: Filling = {}
      // Blanks filled in the builder, or the numbered values of older automations
      for (const [key, f] of Object.entries((payload.filling ?? {}) as Filling)) if (f) filling[key] = { ...f, customText: interpolateVariables(f.customText ?? '', context) }
      const mapping = payload.templateVariablesMapping || data.templateVariablesMapping || {}
      const numbered: [string, string][] = Array.isArray(payload.body_variables) ? payload.body_variables.map((v: string, i: number) => [String(i + 1), v]) : Object.entries(mapping)
      for (const [n, v] of numbered) filling[`body_${n}`] ??= { customText: interpolateVariables(String(v), context) }
      const image = interpolateVariables(payload.header_image_url || payload.headerImageUrl || '', context)
      if (image) filling.header_media_url ??= { customText: image }
      const missing = missingFields(sheet.components, filling)
      if (missing.length) throw new Error(`Modèle incomplet : ${missing.map((f) => f.label).join(', ')}`)
      const components = Array.isArray(payload.components) ? payload.components : buildTemplateComponents(sheet.components, filling, person, '')

      const res = await sendTemplateMessage({
        phoneNumberId: config.phoneNumberId,
        accessToken: config.accessToken,
        to: recipientPhone,
        templateName,
        languageCode: sheet.language,
        components,
      })

      try {
        await logOutboundMessage(context, renderTemplate(sheet.components, components, templateName.replace(/_/g, ' ')), 'template', res.messageId)
      } catch (err) {
        console.error('[Workflow Engine] Failed to log outbound template in DB:', err)
      }

      return res
    }

    case 'send_flow': {
      const flowId = payload.flow_id || payload.flowId || data.flowId
      if (!flowId) {
        throw new Error('Choisissez un formulaire')
      }

      // The builder stores the local flow id (uuid); Meta expects meta_flow_id. Accept both.
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(flowId))
      const { data: flowRow } = await supabaseAdmin
        .from('whatsapp_flows')
        .select('*')
        .eq('organization_id', context.organizationId)
        .eq(isUuid ? 'id' : 'meta_flow_id', flowId)
        .maybeSingle()
      const metaFlowId = flowRow?.meta_flow_id || (isUuid ? null : flowId)
      // The step's own words, else those written with the form
      const written = flowRow?.flow_json?._ui_meta ?? {}
      const flowCta = interpolateVariables(payload.flow_cta || payload.flowCta || data.buttonText || written.flow_cta || 'Ouvrir', context)
      const bodyText = interpolateVariables(payload.body_text || payload.bodyText || data.ctaMessage || written.body_text || 'Merci de remplir ce formulaire', context)
      if (!metaFlowId) {
        throw new Error('Publiez d’abord ce formulaire')
      }

      // Unique per send: the Flow response is matched back to this run through it
      const flowToken = `${metaFlowId}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`

      const res = await sendFlowMessage({
        phoneNumberId: config.phoneNumberId,
        accessToken: config.accessToken,
        to: recipientPhone,
        flowId: metaFlowId,
        flowToken,
        flowCta,
        ...openingOf(flowRow?.flow_json),
        bodyText,
      })

      try {
        await logOutboundMessage(context, bodyText, 'flow', res.messageId)
      } catch (err) {
        console.error('[Workflow Engine] Failed to log outbound flow in DB:', err)
      }

      return { ...res, flowToken }
    }

    case 'send_product':
    case 'send_product_list':
    case 'send_product_carousel': {
      const catalogId = payload.catalogId || data.catalogId
      const ids = productIds(data)
      if (!catalogId || !ids.length) throw new Error('Choisissez au moins un produit du catalogue')
      const bodyText = interpolateVariables(payload.text || data.text || '', context)
      const common = { phoneNumberId: config.phoneNumberId, accessToken: config.accessToken, to: recipientPhone, catalogId }
      const res =
        ids.length === 1
          ? await sendProductMessage({ ...common, productRetailerId: ids[0], bodyText: bodyText || undefined })
          : payload.layout === 'carousel' && ids.length <= 10
            ? await sendProductCarousel({ ...common, retailerIds: ids, bodyText: bodyText || 'Voici notre sélection.' })
            : await sendProductListMessage({
              ...common,
              headerText: 'Nos articles',
              bodyText: bodyText || 'Voici notre sélection.',
              sections: [{ title: 'Articles', product_items: ids.slice(0, 30).map((id) => ({ product_retailer_id: id })) }],
            })
      await logOutboundMessage(context, bodyText || `${ids.length} article${ids.length > 1 ? 's' : ''}`, 'product', res.messageId).catch((err) => console.error('[Workflow Engine] log failed', err))
      return res
    }

    case 'send_catalog': {
      const bodyText = interpolateVariables(payload.message || data.catalogMessage || 'Consultez notre catalogue complet', context)
      const thumbnailProductRetailerId = payload.thumbnailProductRetailerId || data.thumbnailProductRetailerId

      const res = await sendCatalogMessage({
        phoneNumberId: config.phoneNumberId,
        accessToken: config.accessToken,
        to: recipientPhone,
        bodyText,
        thumbnailProductRetailerId,
      })
      await logOutboundMessage(context, bodyText, 'text', res.messageId).catch((err) => console.error('[Workflow Engine] log failed', err))

      return res
    }

    case 'create_saspay_payment': {
      // The amount is never guessed: without one the step stops
      const numericAmount = Math.round(resolveAmount(data, context))
      if (!(numericAmount >= 100)) throw new Error('Montant du paiement introuvable ou inférieur à 100 FCFA')

      // Crucial: Set amount in variables immediately so subsequent expressions in description & message have it!
      if (!context.variables) context.variables = {}
      context.variables.amount = numericAmount
      context.variables.payment_amount = numericAmount
      context.variables.montant = numericAmount

      // 2. Every payment needs an order: it is what credits the merchant wallet
      //    and fires "Paiement confirmé" automations once SasPay confirms.
      const baseUrl = siteUrl()
      const rawDescription = payload.description || payload.paymentDescription || `Paiement WhatsApp - ${context.contact.name || recipientPhone}`
      const description = interpolateVariables(rawDescription, context)

      const { data: currentOrder } = context.order?.id
        ? await supabaseAdmin
            .from('orders')
            .select('id, total_amount, payment_status')
            .eq('id', context.order.id)
            .eq('organization_id', context.organizationId)
            .maybeSingle()
        : { data: null }
      // The link must collect exactly what the order says; another amount gets its own order
      let orderId =
        currentOrder && currentOrder.payment_status !== 'PAID' && Number(currentOrder.total_amount) === numericAmount
          ? currentOrder.id
          : null
      if (!orderId) {
        const { data: createdOrder, error: orderError } = await supabaseAdmin
          .from('orders')
          .insert({
            organization_id: context.organizationId,
            contact_id: context.contact.id || null,
            conversation_id: context.conversationId || null,
            customer_phone: recipientPhone || null,
            total_amount: numericAmount,
            currency: 'XOF',
            status: 'PENDING_PAYMENT',
            payment_status: 'PENDING',
            payment_provider: 'saspay',
            metadata: { source: 'automation', automation_id: context.automationId, description, flow: context.flowResponse ?? null, parent_order: context.order?.id ?? null },
          })
          .select('id, total_amount')
          .single()
        if (orderError || !createdOrder) throw new Error(`Commande non créée : ${orderError?.message}`)
        orderId = createdOrder.id
        context.order = { ...(context.order || {}), ...createdOrder }
      }

      // 3. SasPay checkout session, recorded for reconciliation
      const { checkoutUrl, sessionId } = await createOrderPayment({
        organizationId: context.organizationId,
        orderId: orderId!,
        description,
        customerName: context.contact.name,
        customerPhone: recipientPhone,
        customerEmail: context.flowResponse?.email || context.variables?.email,
        returnUrl: payload.returnUrl || baseUrl,
        metadata: { source: 'automation', automation_id: context.automationId },
      })

      // 5. Expose variables for subsequent nodes
      context.variables.payment_url = checkoutUrl
      context.variables.checkout_url = checkoutUrl

      // 6. Build and send WhatsApp message with REAL link
      const rawMsg = payload.message || payload.paymentMessage || data.paymentMessage || `Veuillez régler votre paiement de {{ amount }} FCFA via ce lien sécurisé :`
      const resolvedMsg = interpolateVariables(rawMsg, context)
      const fullText = resolvedMsg.includes(checkoutUrl)
        ? resolvedMsg
        : `${resolvedMsg}\n\n👉 Lien de paiement sécurisé : ${checkoutUrl}`

      let res: any = { checkoutUrl, sessionId, amount: numericAmount }

      if (recipientPhone && config.accessToken && config.phoneNumberId) {
        res = await sendTextMessage({
          phoneNumberId: config.phoneNumberId,
          accessToken: config.accessToken,
          to: recipientPhone,
          text: fullText,
        })
        try {
          await logOutboundMessage(context, fullText, 'text', res.messageId)
        } catch (err) {
          console.error('[Workflow Engine] Failed to log outbound payment in DB:', err)
        }
      }

      return {
        ...res,
        checkoutUrl,
        sessionId,
        amount: numericAmount,
      }
    }

    case 'add_tag': {
      const tagName = interpolateVariables(payload.tagName || data.tagName || '', context).trim()
      if (!tagName) {
        return { skipped: true, reason: 'Empty tag name' }
      }

      if (context.contact?.id) {
        // Find or create tag
        let { data: existingTag } = await supabaseAdmin
          .from('tags')
          .select('id')
          .eq('organization_id', context.organizationId)
          .ilike('name', tagName)
          .maybeSingle()

        if (!existingTag) {
          const { data: newTag } = await supabaseAdmin
            .from('tags')
            .insert({
              organization_id: context.organizationId,
              name: tagName,
              color: '#3B82F6',
            })
            .select('id')
            .single()
          existingTag = newTag
        }

        if (existingTag?.id) {
          await supabaseAdmin
            .from('contact_tags')
            .upsert({
              contact_id: context.contact.id,
              tag_id: existingTag.id,
            }, { onConflict: 'contact_id,tag_id' })
        }
      }

      if (!context.contact.tags) context.contact.tags = []
      if (!context.contact.tags.includes(tagName)) {
        context.contact.tags.push(tagName)
      }

      return { addedTag: tagName }
    }

    case 'remove_tag': {
      const tagName = interpolateVariables(payload.tagName || data.tagName || '', context).trim()
      if (tagName && context.contact?.id) {
        const { data: tagRow } = await supabaseAdmin
          .from('tags')
          .select('id')
          .eq('organization_id', context.organizationId)
          .ilike('name', tagName)
          .maybeSingle()

        if (tagRow?.id) {
          await supabaseAdmin
            .from('contact_tags')
            .delete()
            .eq('contact_id', context.contact.id)
            .eq('tag_id', tagRow.id)
        }
      }

      if (context.contact?.tags) {
        context.contact.tags = context.contact.tags.filter((t) => t.toLowerCase() !== tagName.toLowerCase())
      }

      return { removedTag: tagName }
    }

    case 'ai_agent': {
      if (!context.conversationId || !context.contact.id) return { skipped: true, reason: 'No conversation' }
      const answer = await replyWithAssistant({
        organizationId: context.organizationId,
        conversationId: context.conversationId,
        contactId: context.contact.id,
        phoneNumberId: config.phoneNumberId,
        customerPhone: recipientPhone,
        messageType: 'text',
        instructions: interpolateVariables(payload.prompt || payload.agentPrompt || data.agentPrompt || '', context),
        force: true,
      })
      if (!answer.sent) throw new Error(answer.reason)
      return { text: answer.text }
    }

    case 'assign_agent': {
      const holder = payload.assignedUserId || payload.agentId || data.assignedUserId
      if (!holder || !context.contact?.phone) return { assignedUserId: null }
      let change: Record<string, unknown>
      try {
        change = await holderChange(context.organizationId, holder)
      } catch (e: any) {
        // They left the team: the automation goes on without them
        return { skipped: true, reason: e.message }
      }
      const query = supabaseAdmin.from('conversations').update({ ...change, updated_at: new Date().toISOString() }).eq('organization_id', context.organizationId)
      const { data: given } = await (context.conversationId ? query.eq('id', context.conversationId) : query.eq('contact_phone', context.contact.phone)).select('id, organization_id, assigned_user_id, contact_name, contact_phone')
      for (const conversation of given ?? []) await tellHolder(conversation)
      // The message that started the automation is still waiting for its answer
      if (holder === 'assistant' && context.message?.id && context.conversationId && context.contact.id) {
        const answer = await replyWithAssistant({
          organizationId: context.organizationId,
          conversationId: context.conversationId,
          contactId: context.contact.id,
          phoneNumberId: config.phoneNumberId,
          customerPhone: recipientPhone,
          messageType: 'text',
        })
        return { assignedUserId: holder, text: answer.sent ? answer.text : undefined }
      }
      return { assignedUserId: holder }
    }

    case 'http_request': {
      const method = payload.method || data.method || 'POST'
      const rawUrl = payload.url || data.url
      if (!rawUrl) {
        throw new Error('Indiquez l’adresse à appeler')
      }

      let url = interpolateVariables(rawUrl, context)

      // Query parameters
      const queryParams = new URLSearchParams()
      if (Array.isArray(payload.queryParams)) {
        for (const q of payload.queryParams) {
          if (q.key) {
            queryParams.append(
              interpolateVariables(q.key, context),
              interpolateVariables(q.value, context)
            )
          }
        }
      }

      // Authentication
      const headers: Record<string, string> = {
        'Accept': 'application/json, text/plain, */*',
        ...(payload.headers || {}),
      }

      const authType = payload.authType || 'none'
      if (authType === 'bearer') {
        const token = interpolateVariables(payload.authToken || '', context)
        if (token) headers['Authorization'] = `Bearer ${token}`
      } else if (authType === 'basic') {
        const u = interpolateVariables(payload.authUsername || '', context)
        const p = interpolateVariables(payload.authPassword || '', context)
        const base64 = Buffer.from(`${u}:${p}`).toString('base64')
        headers['Authorization'] = `Basic ${base64}`
      } else if (authType === 'header') {
        const hName = interpolateVariables(payload.authHeaderName || '', context)
        const hVal = interpolateVariables(payload.authHeaderValue || '', context)
        if (hName) headers[hName] = hVal
      } else if (authType === 'query') {
        const qName = interpolateVariables(payload.authQueryName || '', context)
        const qVal = interpolateVariables(payload.authQueryValue || '', context)
        if (qName) queryParams.append(qName, qVal)
      }

      // Additional custom headers from list
      if (Array.isArray(payload.headersList)) {
        for (const h of payload.headersList) {
          if (h.key) {
            headers[interpolateVariables(h.key, context)] = interpolateVariables(h.value, context)
          }
        }
      }

      // Append query params to URL if any
      const queryString = queryParams.toString()
      if (queryString) {
        url = url.includes('?') ? `${url}&${queryString}` : `${url}?${queryString}`
      }

      // Request body
      let body: any = undefined
      const contentType = payload.contentType || 'json'

      if (method !== 'GET' && method !== 'HEAD') {
        const rawBody = payload.body || data.body
        if (rawBody) {
          const interpolatedBody = interpolateVariables(rawBody, context)
          if (contentType === 'json') {
            headers['Content-Type'] = 'application/json'
            try {
              body = JSON.stringify(JSON.parse(interpolatedBody))
            } catch {
              body = interpolatedBody
            }
          } else if (contentType === 'form') {
            headers['Content-Type'] = 'application/x-www-form-urlencoded'
            body = interpolatedBody
          } else {
            body = interpolatedBody
          }
        }
      }

      const timeoutMs = Math.min(Math.max(Number(payload.timeoutMs) || 15000, 1000), 30000)
      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs)

      try {
        const res = await safeFetch(url, {
          method,
          headers,
          body,
          signal: controller.signal,
          timeoutMs,
        })
        clearTimeout(timeoutId)

        const responseText = await res.text()
        let responseData: any = responseText
        try {
          responseData = JSON.parse(responseText)
        } catch {
          // Keep string
        }

        const resHeaders: Record<string, string> = {}
        res.headers.forEach((v, k) => {
          resHeaders[k] = v
        })

        return {
          status: res.status,
          statusText: res.statusText,
          ok: res.ok,
          headers: resHeaders,
          data: responseData,
        }
      } catch (err: any) {
        clearTimeout(timeoutId)
        if (err.name === 'AbortError') {
          throw new Error(`Délai d'attente dépassé (timeout ${timeoutMs}ms) pour la requête HTTP vers ${url}`)
        }
        throw err
      }
    }

    case 'telegram_message': {
      const botToken = interpolateVariables(payload.telegramBotToken || '', context).trim()
      const rawChatId = interpolateVariables(payload.telegramChatId || '', context).trim()
      const operation = payload.telegramOperation || 'send_message'

      if (!botToken) {
        throw new Error(
          'Ajoutez la clé de votre bot Telegram'
        )
      }
      if (!rawChatId) {
        throw new Error(
          'Indiquez la discussion Telegram'
        )
      }

      // Sanitize chatId (support t.me links and whitespace)
      let cleanChatId = rawChatId.trim()
      if (cleanChatId.startsWith('https://t.me/')) {
        cleanChatId = '@' + cleanChatId.replace('https://t.me/', '').replace('/', '')
      } else if (cleanChatId.startsWith('t.me/')) {
        cleanChatId = '@' + cleanChatId.replace('t.me/', '').replace('/', '')
      }

      const baseUrl = `https://api.telegram.org/bot${botToken}`

      if (operation === 'send_message') {
        const defaultText = `🚨 <b>Notification Whatooz</b>\n👤 Client : ${context.contact.name || 'Inconnu'}\n📱 Téléphone : ${context.contact.phone || 'N/A'}\n💬 Message : ${context.message?.text || 'Déclenchement du workflow'}`
        const rawText = payload.telegramText || data.text || defaultText
        const text = interpolateVariables(rawText, context)
        const parseMode = payload.telegramParseMode && payload.telegramParseMode !== 'None' ? payload.telegramParseMode : 'HTML'

        // First try with parse_mode
        let res = await fetch(`${baseUrl}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: cleanChatId,
            text,
            ...(parseMode ? { parse_mode: parseMode } : {}),
          }),
        })

        let dataRes = await res.json().catch(() => ({}))

        // If entity parsing failed (e.g. unclosed HTML tags or special characters like < > &), retry in plain text
        if (!dataRes.ok && parseMode && dataRes.description?.toLowerCase().includes('parse')) {
          console.warn('[Workflow Engine] Telegram entity parsing failed, retrying without parse_mode...')
          res = await fetch(`${baseUrl}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: cleanChatId,
              text,
            }),
          })
          dataRes = await res.json().catch(() => ({}))
        }

        if (!dataRes.ok) {
          let extraTip = ''
          if (dataRes.error_code === 400 && dataRes.description?.includes('chat not found')) {
            extraTip = ' Astuce: Assurez-vous d\'avoir cliqué sur /start dans le bot depuis ce compte Telegram, ou d\'avoir ajouté le bot comme administrateur du canal/groupe.'
          } else if (dataRes.error_code === 403) {
            extraTip = ' Astuce: Le bot a été bloqué par ce compte ou n\'a pas l\'autorisation d\'envoyer des messages dans ce canal.'
          } else if (dataRes.error_code === 401) {
            extraTip = ' Astuce: Le token du bot est invalide. Vérifiez le token fourni par @BotFather.'
          }
          throw new Error(`Erreur Telegram (${dataRes.error_code || res.status}): ${dataRes.description || res.statusText}.${extraTip}`)
        }
        return dataRes
      } else if (operation === 'send_photo') {
        const photoUrl = interpolateVariables(payload.telegramMediaUrl || '', context).trim()
        const caption = interpolateVariables(payload.telegramCaption || '', context)
        const parseMode = payload.telegramParseMode && payload.telegramParseMode !== 'None' ? payload.telegramParseMode : undefined

        if (!photoUrl) {
          throw new Error('Indiquez la photo à envoyer')
        }

        let res = await fetch(`${baseUrl}/sendPhoto`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: cleanChatId,
            photo: photoUrl,
            caption: caption || undefined,
            ...(parseMode ? { parse_mode: parseMode } : {}),
          }),
        })

        let dataRes = await res.json().catch(() => ({}))

        // Retry without parse_mode if entity error
        if (!dataRes.ok && parseMode && dataRes.description?.toLowerCase().includes('parse')) {
          res = await fetch(`${baseUrl}/sendPhoto`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: cleanChatId,
              photo: photoUrl,
              caption: caption || undefined,
            }),
          })
          dataRes = await res.json().catch(() => ({}))
        }

        if (!dataRes.ok) {
          throw new Error(`Erreur Telegram (Photo): ${dataRes.description || res.statusText}`)
        }
        return dataRes
      } else if (operation === 'send_document') {
        const docUrl = interpolateVariables(payload.telegramMediaUrl || '', context).trim()
        const caption = interpolateVariables(payload.telegramCaption || '', context)

        if (!docUrl) {
          throw new Error('Indiquez le document à envoyer')
        }

        const res = await fetch(`${baseUrl}/sendDocument`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: cleanChatId,
            document: docUrl,
            caption: caption || undefined,
          }),
        })

        const dataRes = await res.json().catch(() => ({}))
        if (!dataRes.ok) {
          throw new Error(`Erreur Telegram (Document): ${dataRes.description || res.statusText}`)
        }
        return dataRes
      }

      throw new Error(`Opération Telegram inconnue: ${operation}`)
    }

    case 'google_sheets': {
      // OAuth mode ("Connecter Google"): column mapping by header names
      if (payload.sheetsConnectionId) {
        const spreadsheetId = parseSpreadsheetId(payload.sheetsSpreadsheetId || '')
        const sheet = interpolateVariables(payload.sheetsSheetName || 'Feuille 1', context).trim()
        if (!spreadsheetId) throw new Error('Choisissez une feuille Google Sheets')
        const token = await getGoogleAccessToken(payload.sheetsConnectionId, context.organizationId)

        const values: Record<string, unknown> = {}
        if (payload.sheetsAutoMapFlow && context.flowResponse) {
          // Every Flow answer becomes a column, plus useful context
          values['Date'] = new Date().toLocaleString('fr-FR', { timeZone: 'Africa/Abidjan' })
          values['Nom WhatsApp'] = context.contact?.name || ''
          values['Téléphone'] = context.contact?.phone || ''
          for (const [k, v] of Object.entries(context.flowResponse)) {
            if (k === 'flow_token') continue
            values[k] = typeof v === 'object' ? JSON.stringify(v) : v
          }
        }
        for (const c of (payload.sheetsColumns as Array<{ column: string; value: string }>) || []) {
          if (c?.column) values[c.column.trim()] = interpolateVariables(String(c.value ?? ''), context)
        }

        const op = payload.sheetsOperation || 'append_row'
        if (op === 'read_rows') {
          const rows = await readRows(token, spreadsheetId, sheet, payload.sheetsLookupColumn
            ? { column: payload.sheetsLookupColumn, value: interpolateVariables(payload.sheetsLookupValue || '', context) }
            : undefined)
          context.variables = { ...(context.variables || {}), sheet_found: rows.length > 0 ? 'oui' : 'non' }
          return { rows: rows.slice(0, 100), count: rows.length, first: rows[0] ?? null, found: rows.length > 0 }
        }
        if (op === 'update_row') {
          if (!payload.sheetsLookupColumn) throw new Error('Choisissez la colonne de correspondance')
          return await updateRowByMatch(
            token, spreadsheetId, sheet, payload.sheetsLookupColumn,
            interpolateVariables(payload.sheetsLookupValue || '', context), values
          )
        }
        if (!Object.keys(values).length) throw new Error('Aucune colonne à remplir dans la feuille')
        return await appendRowByHeaders(token, spreadsheetId, sheet, values)
      }

      const operation = payload.sheetsOperation || 'append_row'
      const authMode = payload.sheetsAuthMode || 'webhook_url'
      const spreadsheetId = interpolateVariables(payload.sheetsSpreadsheetId || '', context).trim()
      const sheetName = interpolateVariables(payload.sheetsSheetName || 'Feuille 1', context).trim()

      if (authMode === 'webhook_url') {
        const webhookUrl = interpolateVariables(payload.sheetsWebhookUrl || '', context).trim()
        if (!webhookUrl) {
          throw new Error('Choisissez une feuille Google Sheets')
        }

        const rawData = payload.sheetsRowData || '{}'
        const interpolatedData = interpolateVariables(rawData, context)
        let parsedData: any
        try {
          parsedData = JSON.parse(interpolatedData)
        } catch {
          parsedData = { value: interpolatedData }
        }

        const res = await safeFetch(webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: operation,
            spreadsheetId,
            sheetName,
            data: parsedData,
            contact: context.contact,
            timestamp: new Date().toISOString(),
          }),
        })

        const responseText = await res.text()
        let responseData: any = responseText
        try {
          responseData = JSON.parse(responseText)
        } catch {}

        return {
          success: res.ok,
          status: res.status,
          data: responseData,
        }
      } else {
        // Direct Google Sheets API v4
        const token = interpolateVariables(payload.sheetsApiKeyOrToken || '', context).trim()
        if (!token) {
          throw new Error('Connectez un compte Google')
        }
        if (!spreadsheetId) {
          throw new Error('Choisissez une feuille Google Sheets')
        }

        const range = sheetName || 'A1'

        if (operation === 'append_row') {
          const rawData = payload.sheetsRowData || '[]'
          const interpolated = interpolateVariables(rawData, context)
          let rowValues: any[] = []
          try {
            const parsed = JSON.parse(interpolated)
            rowValues = Array.isArray(parsed) ? parsed : Object.values(parsed)
          } catch {
            rowValues = interpolated.split(',').map((s) => s.trim())
          }

          const apiUrl = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(range)}:append?valueInputOption=USER_ENTERED`
          const res = await fetch(apiUrl, {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              values: [rowValues],
            }),
          })

          const dataRes = await res.json()
          if (!res.ok) {
            throw new Error(`Google Sheets API Error (${res.status}): ${dataRes.error?.message || res.statusText}`)
          }
          return dataRes
        } else if (operation === 'read_rows') {
          const apiUrl = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(range)}`
          const res = await fetch(apiUrl, {
            method: 'GET',
            headers: {
              'Authorization': `Bearer ${token}`,
            },
          })

          const dataRes = await res.json()
          if (!res.ok) {
            throw new Error(`Google Sheets API Error (${res.status}): ${dataRes.error?.message || res.statusText}`)
          }
          return dataRes
        } else if (operation === 'clear') {
          const apiUrl = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(range)}:clear`
          const res = await fetch(apiUrl, {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
          })

          const dataRes = await res.json()
          return dataRes
        }
      }

      return { success: true }
    }

    case 'google_calendar': {
      const token = payload.calendarConnectionId
        ? await getGoogleAccessToken(payload.calendarConnectionId, context.organizationId)
        : interpolateVariables(payload.calendarAuthToken || '', context).trim()
      if (!token) throw new Error('Connectez un compte Google pour créer le rendez-vous')

      const calendarId = interpolateVariables(payload.calendarId || 'primary', context).trim()
      const operation = payload.calendarOperation || 'create_event'
      const baseUrl = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`

      if (operation === 'create_event') {
        const summary = interpolateVariables(payload.calendarSummary || 'Rendez-vous Whatooz', context)
        const description = interpolateVariables(payload.calendarDescription || '', context)
        const startTimeRaw = interpolateVariables(payload.calendarStartTime || '', context).trim()
        const endTimeRaw = interpolateVariables(payload.calendarEndTime || '', context).trim()
        const attendeeEmail = interpolateVariables(payload.calendarAttendeeEmail || '', context).trim()

        const slot = eventSlot(startTimeRaw, endTimeRaw, Number(payload.calendarMinutes) || 60, payload.calendarTimeZone || 'Africa/Douala')

        const eventPayload: any = {
          summary,
          description,
          ...slot,
        }

        if (attendeeEmail) {
          eventPayload.attendees = [{ email: attendeeEmail }]
        }

        const res = await fetch(baseUrl, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(eventPayload),
        })

        const dataRes = await res.json()
        if (!res.ok) {
          throw new Error(`Google Calendar API Error (${res.status}): ${dataRes.error?.message || res.statusText}`)
        }
        return dataRes
      } else if (operation === 'list_events') {
        const res = await fetch(`${baseUrl}?maxResults=10&singleEvents=true&orderBy=startTime`, {
          method: 'GET',
          headers: {
            'Authorization': `Bearer ${token}`,
          },
        })

        const dataRes = await res.json()
        if (!res.ok) {
          throw new Error(`Google Calendar API Error: ${dataRes.error?.message || res.statusText}`)
        }
        return dataRes
      }

      throw new Error(`Opération Google Calendar inconnue: ${operation}`)
    }

    case 'notion': {
      const apiKey = interpolateVariables(payload.notionApiKey || '', context).trim()
      if (!apiKey) {
        throw new Error('Ajoutez la clé Notion')
      }

      const operation = payload.notionOperation || 'create_page'
      const headers = {
        'Authorization': `Bearer ${apiKey}`,
        'Notion-Version': '2022-06-28',
        'Content-Type': 'application/json',
      }

      if (operation === 'create_page') {
        const databaseId = notionId(interpolateVariables(payload.notionDatabaseId || '', context))
        const pageTitle = interpolateVariables(payload.notionPageTitle || `Lead: ${context.contact.name || context.contact.phone}`, context)
        if (!databaseId) throw new Error('Indiquez la base Notion')
        const schemaRes = await fetch(`https://api.notion.com/v1/databases/${encodeURIComponent(databaseId)}`, { headers })
        const schema: any = await schemaRes.json()
        if (!schemaRes.ok) throw new Error(`Notion : ${schema.message || 'base inaccessible, partagez-la avec votre intégration'}`)
        const values: Record<string, string> = {}
        for (const c of (payload.notionColumns ?? []) as { column: string; value: string }[]) if (c?.column) values[c.column.trim()] = interpolateVariables(String(c.value ?? ''), context)
        try {
          for (const [k, v] of Object.entries(JSON.parse(interpolateVariables(payload.notionPropertiesJson || '{}', context)))) if (typeof v !== 'object') values[k] ??= String(v)
        } catch {
          // Older free text that is not JSON: ignored
        }
        const pagePayload = { parent: { database_id: databaseId }, properties: notionProperties(schema.properties ?? {}, pageTitle, values) }

        const res = await fetch('https://api.notion.com/v1/pages', {
          method: 'POST',
          headers,
          body: JSON.stringify(pagePayload),
        })

        const dataRes = await res.json()
        if (!res.ok) {
          throw new Error(`Notion API Error (${res.status}): ${dataRes.message || res.statusText}`)
        }
        return dataRes
      } else if (operation === 'append_block') {
        const pageOrBlockId = interpolateVariables(payload.notionPageId || '', context).trim()
        const content = interpolateVariables(payload.notionContent || '', context)

        if (!pageOrBlockId) {
          throw new Error(`ID de page ou bloc Notion manquant`)
        }

        const blockPayload = {
          children: [
            {
              object: 'block',
              type: 'paragraph',
              paragraph: {
                rich_text: [{ type: 'text', text: { content } }],
              },
            },
          ],
        }

        const res = await fetch(`https://api.notion.com/v1/blocks/${pageOrBlockId}/children`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify(blockPayload),
        })

        const dataRes = await res.json()
        if (!res.ok) {
          throw new Error(`Notion API Error: ${dataRes.message || res.statusText}`)
        }
        return dataRes
      } else if (operation === 'query_database') {
        const databaseId = interpolateVariables(payload.notionDatabaseId || '', context).trim()
        if (!databaseId) {
          throw new Error(`Database ID Notion manquant`)
        }

        const res = await fetch(`https://api.notion.com/v1/databases/${databaseId}/query`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ page_size: 10 }),
        })

        const dataRes = await res.json()
        if (!res.ok) {
          throw new Error(`Notion API Error: ${dataRes.message || res.statusText}`)
        }
        return dataRes
      }

      throw new Error(`Opération Notion non supportée: ${operation}`)
    }

    default:
      console.warn(`[Workflow Engine] Unhandled action type: ${actionType}`)
      return { warning: `Type d'action non géré: ${actionType}` }
  }
}

/**
 * Helper to log an outbound message in conversations/messages table.
 */
async function logOutboundMessage(context: WorkflowExecutionContext, text: string, type: string, wamid: string) {
  if (!context.phoneNumberId) return
  await recordOutbound({
    organizationId: context.organizationId,
    conversationId: context.conversationId,
    phoneNumberId: context.phoneNumberId,
    to: context.contact.phone,
    type,
    text,
    wamid,
    sentBy: 'automation',
  })
}

/**
 * Execute an entire automation workflow (Graph DAG traversal engine).
 */
export async function executeAutomationWorkflow(
  automation: {
    id: string
    name: string
    nodes?: BuilderNode[]
    edges?: BuilderEdge[]
    action_type?: string
    action_payload?: any
  },
  context: WorkflowExecutionContext,
  config: WorkflowEngineConfig,
  options: { startNodeIds?: string[]; act?: typeof executeActionNode; simulated?: boolean } = {}
): Promise<WorkflowExecutionContext> {
  const nodes = automation.nodes || []
  if (!context.pauses) context.pauses = []
  context.phoneNumberId = context.phoneNumberId || config.phoneNumberId
  const edges = automation.edges || []
  if (!context.variables) context.variables = {}

  console.log(`[Workflow Engine] Starting execution of automation "${automation.name}" (${automation.id}) with ${nodes.length} nodes and ${edges.length} edges`)

  // If no canvas nodes exist, fallback to legacy single action execution
  if (nodes.length === 0) {
    if (automation.action_type) {
      const mockNode: BuilderNode = {
        id: 'legacy-root',
        type: 'actionNode',
        position: { x: 0, y: 0 },
        data: {
          label: automation.name,
          actionType: (automation.action_type === 'send_text' ? 'send_message' : automation.action_type) as any,
          actionPayload: automation.action_payload,
        },
      }
      try {
        const out = await executeActionNode(mockNode, context, config)
        context.logs.push({
          nodeId: mockNode.id,
          nodeType: 'actionNode',
          action: automation.action_type,
          status: 'success',
          output: out,
          timestamp: new Date().toISOString(),
        })
      } catch (err: any) {
        context.logs.push({
          nodeId: mockNode.id,
          nodeType: 'actionNode',
          action: automation.action_type,
          status: 'failed',
          error: err.message,
          timestamp: new Date().toISOString(),
        })
      }
    }
    return context
  }

  /** Targets of a node, split by output handle ('timeout' vs everything else). */
  const targetsOf = (nodeId: string) => {
    const out = edges.filter((e) => e.source === nodeId)
    return {
      next: out.filter((e) => e.sourceHandle !== 'timeout').map((e) => e.target),
      timeout: out.filter((e) => e.sourceHandle === 'timeout').map((e) => e.target),
    }
  }
  const minutesFromNow = (m: number) => new Date(Date.now() + m * 60000).toISOString()

  // 1. Find trigger node
  const triggerNode = nodes.find((n) => n.type === 'triggerNode')
  if (!triggerNode && !options.startNodeIds) {
    console.warn(`[Workflow Engine] No trigger node found in automation ${automation.id}`)
    return context
  }

  // 2. Traversal queue starting with outgoing nodes from trigger
  const queue: Array<{ nodeId: string; parentOutputHandle?: string }> = []
  if (options.startNodeIds) {
    // Resuming a paused run
    for (const id of options.startNodeIds) queue.push({ nodeId: id })
  } else {
    const initialEdges = edges.filter((e) => e.source === triggerNode!.id)
    for (const edge of initialEdges) {
      queue.push({ nodeId: edge.target, parentOutputHandle: edge.sourceHandle || undefined })
    }
  }

  const visitedCount = new Map<string, number>()
  const MAX_STEP_LIMIT = 50 // prevent infinite loops
  let totalSteps = 0

  while (queue.length > 0 && totalSteps < MAX_STEP_LIMIT) {
    totalSteps++
    const { nodeId } = queue.shift()!
    const node = nodes.find((n) => n.id === nodeId)
    if (!node) continue

    const count = visitedCount.get(nodeId) || 0
    if (count > 5) {
      console.warn(`[Workflow Engine] Node ${nodeId} loop threshold reached, stopping branch`)
      continue
    }
    visitedCount.set(nodeId, count + 1)

    // Execute according to node type
    if (node.type === 'actionNode') {
      try {
        const output = await (options.act ?? executeActionNode)(node, context, config)
        context.steps[node.id] = output
        context.logs.push({
          nodeId: node.id,
          nodeType: 'actionNode',
          action: (node.data as any).actionType || 'action',
          status: 'success',
          output,
          timestamp: new Date().toISOString(),
        })

        const actionData = node.data as any
        const { next, timeout } = targetsOf(node.id)
        if (actionData.actionType === 'send_choices') {
          // The path depends on the reply: see replyPath
          context.pauses.push({
            kind: 'reply',
            nodeId: node.id,
            resumeAt: minutesFromNow(Number(actionData.timeoutMinutes) || 24 * 60),
            saveAs: actionData.saveAs || undefined,
            nextNodeIds: next,
            timeoutNodeIds: timeout,
          })
        } else if (actionData.actionType === 'send_flow' && actionData.waitForResponse !== false && next.length > 0) {
          // Durable wait: the rest of this branch runs when the customer submits the Flow
          context.pauses.push({
            kind: 'flow_response',
            nodeId: node.id,
            flowToken: output?.flowToken,
            resumeAt: minutesFromNow(Number(actionData.timeoutMinutes) || 24 * 60),
            nextNodeIds: next,
            timeoutNodeIds: timeout,
          })
        } else {
          for (const id of next) queue.push({ nodeId: id })
        }
      } catch (err: any) {
        console.error(`[Workflow Engine] Error executing action node ${node.id}:`, err)
        context.logs.push({
          nodeId: node.id,
          nodeType: 'actionNode',
          action: (node.data as any).actionType || 'action',
          status: 'failed',
          error: err.message,
          timestamp: new Date().toISOString(),
        })
        // Break this branch on failure
        continue
      }
    } else if (node.type === 'conditionNode') {
      const isTrue = evaluateCondition(node, context)
      context.steps[node.id] = { result: isTrue }
      context.logs.push({
        nodeId: node.id,
        nodeType: 'conditionNode',
        action: 'condition',
        status: 'success',
        output: { result: isTrue },
        timestamp: new Date().toISOString(),
      })

      // Downstream edges: filter by handle 'true' vs 'false'
      const outgoing = edges.filter((e) => e.source === node.id)
      for (const edge of outgoing) {
        if (isTrue && (edge.sourceHandle === 'true' || !edge.sourceHandle)) {
          queue.push({ nodeId: edge.target, parentOutputHandle: 'true' })
        } else if (!isTrue && edge.sourceHandle === 'false') {
          queue.push({ nodeId: edge.target, parentOutputHandle: 'false' })
        }
      }
    } else if (node.type === 'delayNode') {
      const delayMinutes = (node.data as any).delayMinutes || 0
      const delaySeconds = (node.data as any).delaySeconds || delayMinutes * 60

      context.logs.push({
        nodeId: node.id,
        nodeType: 'delayNode',
        action: 'delay',
        status: 'success',
        output: { delaySeconds },
        timestamp: new Date().toISOString(),
      })

      const { next } = targetsOf(node.id)
      if (options.simulated) {
        for (const id of next) queue.push({ nodeId: id })
      } else if (delaySeconds > 20) {
        // Durable delay: resumed by the scheduler (no serverless timeouts)
        context.pauses.push({
          kind: 'delay',
          nodeId: node.id,
          resumeAt: new Date(Date.now() + delaySeconds * 1000).toISOString(),
          nextNodeIds: next,
          timeoutNodeIds: [],
        })
      } else {
        if (delaySeconds > 0) await new Promise((resolve) => setTimeout(resolve, delaySeconds * 1000))
        for (const id of next) queue.push({ nodeId: id })
      }
    } else if (node.type === 'waitNode') {
      const w = node.data as any
      const { next, timeout } = targetsOf(node.id)
      context.pauses.push({
        kind: w.waitFor === 'flow_response' ? 'flow_response' : 'reply',
        nodeId: node.id,
        resumeAt: minutesFromNow(Number(w.timeoutMinutes) || 24 * 60),
        saveAs: w.saveAs || undefined,
        nextNodeIds: next,
        timeoutNodeIds: timeout,
      })
      context.logs.push({
        nodeId: node.id,
        nodeType: 'waitNode',
        action: `wait_${w.waitFor || 'reply'}`,
        status: 'success',
        output: { waitingFor: w.waitFor || 'reply' },
        timestamp: new Date().toISOString(),
      })
    }
  }

  if (options.simulated) return context

  // Update automation execution counter
  try {
    const { error: rpcErr } = await supabaseAdmin.rpc('increment_automation_executions', {
      p_automation_id: automation.id,
    })
    if (rpcErr) {
      // Fallback manual increment
      const { data: current } = await supabaseAdmin
        .from('automations')
        .select('executions_count')
        .eq('id', automation.id)
        .single()
      await supabaseAdmin
        .from('automations')
        .update({
          executions_count: (current?.executions_count || 0) + 1,
          updated_at: new Date().toISOString(),
        })
        .eq('id', automation.id)
    }
  } catch (err) {
    console.error('[Workflow Engine] Failed to increment execution count:', err)
  }

  console.log(`[Workflow Engine] Finished execution of "${automation.name}". Steps executed: ${context.logs.length}`)
  return context
}
