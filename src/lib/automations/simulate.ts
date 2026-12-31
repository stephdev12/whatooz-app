import { generateAnswer } from '@/lib/ai/assistant'
import { getAssistantSettings, resolveModelAccess } from '@/lib/ai/settings'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { resolveTemplate } from '@/lib/campaigns/send'
import { buildTemplateComponents, renderTemplate, type Filling } from '@/lib/templates/fill'
import { formFields, type FormField } from '@/lib/whatsapp/flows/fields'
import { getFlow } from '@/lib/whatsapp/flows/service'
import type { BuilderEdge, BuilderNode, WorkflowExecutionContext, WorkflowPause } from '@/components/automations/builder/types'
import { choicesOf, paymentAmount, productIds, replyPath } from './blocks'
import { executeAutomationWorkflow, interpolateVariables, resolveAmount } from './workflow-engine'

/** What the customer would see, or what would happen, for one step. */
export interface Shown {
  kind: 'message' | 'form' | 'payment' | 'products' | 'note'
  text: string
  button?: string
  choices?: string[]
  fields?: FormField[]
}

/** Plays a step without sending, charging or calling anything. */
async function pretend(node: BuilderNode, context: WorkflowExecutionContext): Promise<Shown> {
  const d = node.data as any
  const p = d.actionPayload ?? {}
  const say = (text: unknown) => interpolateVariables(String(text ?? ''), context).trim()
  switch (d.actionType) {
    case 'send_message': {
      const text = say(p.text ?? d.text)
      if (!text) throw new Error('Le message est vide')
      return { kind: 'message', text }
    }
    case 'send_choices': {
      const text = say(p.text)
      const choices = choicesOf(d).map((c) => c.label.trim()).filter(Boolean)
      if (!text || !choices.length) throw new Error('Écrivez la question et ses choix')
      return { kind: 'message', text, choices }
    }
    case 'send_template': {
      const name = p.templateName || p.template_name || d.templateName || d.templateId
      if (!name) throw new Error('Choisissez un modèle')
      const sheet = await resolveTemplate(context.organizationId, { templateName: name, languageCode: p.languageCode || d.actionLanguage }, null, '')
      const filling: Filling = {}
      for (const [k, f] of Object.entries((p.filling ?? {}) as Filling)) if (f) filling[k] = { ...f, customText: say(f.customText) }
      for (const [n, v] of Object.entries(p.templateVariablesMapping ?? {})) filling[`body_${n}`] ??= { customText: say(v) }
      return { kind: 'message', text: renderTemplate(sheet.components, buildTemplateComponents(sheet.components, filling, context.contact, ''), String(name).replace(/_/g, ' ')) }
    }
    case 'send_flow': {
      const flow = await getFlow(context.organizationId, String(p.flow_id || p.flowId || d.flowId || ''))
      if (!flow) throw new Error('Choisissez un formulaire')
      return { kind: 'form', text: say(d.ctaMessage || p.bodyText) || flow.name, button: say(d.buttonText || p.flowCta) || 'Ouvrir', fields: formFields(flow.flow_json) }
    }
    case 'create_saspay_payment': {
      const amount = Math.round(resolveAmount(d, context))
      if (!(amount >= 100)) throw new Error(/order\.total|amount/.test(String(paymentAmount(d))) ? 'Aucune commande dans cet essai : le montant est inconnu' : 'Montant introuvable ou inférieur à 100 FCFA')
      context.variables = { ...context.variables, amount, montant: amount, payment_url: 'https://lien-de-paiement' }
      return { kind: 'payment', text: say(p.message || p.paymentMessage || d.paymentMessage) || 'Voici votre lien de paiement :', button: `Payer ${amount.toLocaleString('fr-FR')} FCFA` }
    }
    case 'send_product':
    case 'send_product_list':
    case 'send_product_carousel': {
      const { data } = await supabaseAdmin.from('meta_catalog_products').select('name').eq('organization_id', context.organizationId).in('retailer_id', productIds(d))
      return { kind: 'products', text: [say(p.text), ...(data ?? []).map((x) => `• ${x.name}`)].filter(Boolean).join('\n') || 'Articles' }
    }
    case 'send_catalog':
      return { kind: 'products', text: say(p.message || d.catalogMessage) || 'Voici notre catalogue.', button: 'Voir le catalogue' }
    case 'ai_agent': {
      const settings = await getAssistantSettings(context.organizationId)
      const access = settings && resolveModelAccess(settings)
      if (!settings || !access) throw new Error('L’assistant n’a pas encore de service IA')
      const { text } = await generateAnswer({
        organizationId: context.organizationId,
        settings: { ...settings, instructions: [settings.instructions, say(p.prompt || p.agentPrompt)].filter(Boolean).join('\n') },
        access,
        history: [{ role: 'user', text: context.message?.text || 'Bonjour' }],
        customer: { name: context.contact.name ?? 'Client', phone: context.contact.phone },
        dryRun: true,
      })
      return { kind: 'message', text }
    }
    case 'add_tag':
      context.contact.tags = [...new Set([...(context.contact.tags ?? []), say(p.tagName || d.tagName)])]
      return { kind: 'note', text: `Étiquette « ${say(p.tagName || d.tagName)} » ajoutée` }
    case 'remove_tag':
      context.contact.tags = (context.contact.tags ?? []).filter((t) => t.toLowerCase() !== say(p.tagName || d.tagName).toLowerCase())
      return { kind: 'note', text: `Étiquette « ${say(p.tagName || d.tagName)} » retirée` }
    case 'assign_agent':
      return { kind: 'note', text: `Confiée à ${d.assigneeName || 'l’équipe'}` }
    case 'telegram_message':
      return { kind: 'note', text: `Telegram : ${say(p.telegramText || p.telegramCaption)}` }
    case 'google_sheets':
      return { kind: 'note', text: `Google Sheets : ${p.sheetsSpreadsheetTitle || 'ligne ajoutée'}` }
    case 'google_calendar':
      return { kind: 'note', text: `Google Agenda : ${say(p.calendarSummary)}` }
    case 'notion':
      return { kind: 'note', text: `Notion : ${say(p.notionPageTitle)}` }
    case 'http_request':
      return { kind: 'note', text: `${p.method || 'POST'} ${say(p.url).replace(/^https?:\/\//, '')}` }
  }
  return { kind: 'note', text: 'Étape non reconnue' }
}

export interface Memory {
  contact: { name: string; phone: string; tags: string[] }
  variables: Record<string, unknown>
  order?: Record<string, unknown>
  flowResponse?: Record<string, unknown>
}

/** One round: from the trigger, or from the step that was waiting. */
export async function simulate(input: {
  organizationId: string
  nodes: BuilderNode[]
  edges: BuilderEdge[]
  text: string
  memory: Memory
  resume?: Pick<WorkflowPause, 'nodeId' | 'nextNodeIds' | 'timeoutNodeIds' | 'saveAs' | 'kind'> & { timedOut?: boolean; answers?: Record<string, unknown> }
}) {
  const { resume, memory } = input
  const context: WorkflowExecutionContext = {
    organizationId: input.organizationId,
    contact: { ...memory.contact },
    message: { text: input.text },
    order: memory.order,
    flowResponse: resume?.answers ?? memory.flowResponse,
    variables: { ...memory.variables, ...resume?.answers, ...(resume?.saveAs && !resume.timedOut ? { [resume.saveAs]: input.text } : {}) },
    steps: {},
    logs: [],
  }
  const question = !resume?.timedOut && input.nodes.find((n) => n.id === resume?.nodeId && (n.data as any).actionType === 'send_choices')
  const next = question ? replyPath(question, input.edges, input.text).next : resume?.nextNodeIds
  await executeAutomationWorkflow({ id: 'essai', name: 'essai', nodes: input.nodes, edges: input.edges }, context, { accessToken: '', phoneNumberId: '' }, {
    act: pretend,
    simulated: true,
    ...(resume && { startNodeIds: resume.timedOut ? resume.timeoutNodeIds : next }),
  })
  return {
    steps: context.logs.map((l) => ({ nodeId: l.nodeId, status: l.status, error: l.error, shown: l.nodeType === 'actionNode' && l.status === 'success' ? (l.output as Shown) : undefined, result: l.output?.result as boolean | undefined })),
    wait: context.pauses?.[0] ?? null,
    memory: { contact: context.contact as Memory['contact'], variables: context.variables ?? {}, order: context.order, flowResponse: context.flowResponse } satisfies Memory,
  }
}
