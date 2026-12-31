import { supabaseAdmin } from '@/lib/supabase/admin'
import { decrypt } from '@/lib/whatsapp/encryption'
import { getWhatsAppConfig } from '@/lib/whatsapp/config-resolver'
import { getSubscriptionState } from '@/lib/quota'
import { replyPath } from './blocks'
import { executeAutomationWorkflow, type WorkflowEngineConfig } from './workflow-engine'
import type { WorkflowExecutionContext, WorkflowPause } from '@/components/automations/builder/types'

/**
 * Durable workflow runtime.
 * - startRun: executes a triggered automation and records it in workflow_runs
 * - paused branches (delay / reply / flow response) are stored in workflow_waits
 * - resumeFromIncoming: called by the WhatsApp webhook to resume waiting runs
 * - processDueWaits: called by the scheduler for delays and timeouts
 */

type Automation = { id: string; name: string; organization_id: string; nodes?: any[]; edges?: any[]; action_type?: string; action_payload?: any }

const MAX_LOGS = 200

function strip(ctx: WorkflowExecutionContext): WorkflowExecutionContext {
  // Persist only what is needed to resume; logs live on the run row
  const { pauses: _p, logs: _l, ...rest } = ctx
  return { ...rest, logs: [], pauses: [] } as WorkflowExecutionContext
}

async function appendRunLogs(runId: string, logs: WorkflowExecutionContext['logs']) {
  if (!logs.length) return
  const { data: run } = await supabaseAdmin.from('workflow_runs').select('logs').eq('id', runId).single()
  const merged = [...((run?.logs as any[]) ?? []), ...logs].slice(-MAX_LOGS)
  await supabaseAdmin.from('workflow_runs').update({ logs: merged }).eq('id', runId)
}

async function persistPauses(runId: string, automation: Automation, ctx: WorkflowExecutionContext, pauses: WorkflowPause[]) {
  if (!pauses.length) return
  const rows = pauses.map((p) => ({
    run_id: runId,
    automation_id: automation.id,
    organization_id: automation.organization_id,
    conversation_id: ctx.conversationId ?? null,
    node_id: p.nodeId,
    kind: p.kind,
    flow_token: p.flowToken ?? null,
    save_as: p.saveAs ?? null,
    resume_at: p.resumeAt ?? null,
    next_node_ids: p.nextNodeIds,
    timeout_node_ids: p.timeoutNodeIds,
    context: strip(ctx),
  }))
  const { error } = await supabaseAdmin.from('workflow_waits').insert(rows)
  if (error) console.error('[Runtime] persist waits failed', error)
}

/** Recomputes the run status from its pending waits. */
async function finalizeRun(runId: string, failed?: string) {
  const { count } = await supabaseAdmin
    .from('workflow_waits')
    .select('id', { count: 'exact', head: true })
    .eq('run_id', runId)
    .in('status', ['waiting', 'processing'])
  const waiting = (count ?? 0) > 0
  await supabaseAdmin
    .from('workflow_runs')
    .update({
      status: failed ? 'failed' : waiting ? 'waiting' : 'completed',
      error: failed ?? null,
      finished_at: waiting ? null : new Date().toISOString(),
    })
    .eq('id', runId)
}

const hasFailure = (ctx: WorkflowExecutionContext) => ctx.logs.find((l) => l.status === 'failed')?.error

/** What steps may ask about: the customer's tags, the order's real amount. */
async function complete(context: WorkflowExecutionContext) {
  const [{ data: tags }, { data: order }] = await Promise.all([
    context.contact.id && !context.contact.tags
      ? supabaseAdmin.from('contact_tags').select('tags(name)').eq('contact_id', context.contact.id)
      : Promise.resolve({ data: null }),
    context.order?.id && context.order.total_amount === undefined
      ? supabaseAdmin.from('orders').select('id, total_amount, currency, status').eq('id', context.order.id).eq('organization_id', context.organizationId).maybeSingle()
      : Promise.resolve({ data: null }),
  ])
  if (tags) context.contact.tags = tags.map((t: any) => t.tags?.name).filter(Boolean)
  if (order) context.order = { ...context.order, ...order }
  if (context.order?.total_amount !== undefined) context.order.total ??= Number(context.order.total_amount)
}

/** Starts a new execution of an automation for a trigger. */
export async function startRun(
  automation: Automation,
  context: WorkflowExecutionContext,
  config: WorkflowEngineConfig,
  meta: { triggerType?: string; isTest?: boolean } = {}
): Promise<WorkflowExecutionContext> {
  const { data: run } = await supabaseAdmin
    .from('workflow_runs')
    .insert({
      automation_id: automation.id,
      organization_id: automation.organization_id,
      conversation_id: context.conversationId ?? null,
      contact_id: context.contact?.id ?? null,
      contact_phone: context.contact?.phone ?? null,
      trigger_type: meta.triggerType ?? null,
      is_test: !!meta.isTest,
    })
    .select('id')
    .single()

  context.runId = run?.id
  context.pauses = []
  await complete(context)
  let result = context
  let fatal: string | undefined
  try {
    result = await executeAutomationWorkflow(automation, context, config)
  } catch (e: any) {
    fatal = e?.message || 'Erreur inconnue'
  }

  if (run?.id) {
    await appendRunLogs(run.id, result.logs)
    await persistPauses(run.id, automation, result, result.pauses ?? [])
    await finalizeRun(run.id, fatal ?? hasFailure(result))
  }
  return result
}

async function engineConfigFor(ctx: WorkflowExecutionContext): Promise<WorkflowEngineConfig | null> {
  const cfg = await getWhatsAppConfig<{ access_token_encrypted: string; phone_number_id: string; waba_id: string }>({
    organizationId: ctx.organizationId,
    phoneNumberId: ctx.phoneNumberId,
    conversationId: ctx.conversationId,
    select: 'access_token_encrypted, phone_number_id, waba_id',
  })
  if (!cfg?.access_token_encrypted) return null
  return { accessToken: decrypt(cfg.access_token_encrypted), phoneNumberId: cfg.phone_number_id, wabaId: cfg.waba_id }
}

/** Resumes one claimed wait on the given branch. */
async function resumeWait(
  wait: any,
  branch: 'next' | 'timeout',
  patch: (ctx: WorkflowExecutionContext) => void
) {
  const startNodeIds: string[] = branch === 'next' ? wait.next_node_ids : wait.timeout_node_ids
  await supabaseAdmin
    .from('workflow_waits')
    .update({ status: branch === 'next' ? 'resumed' : 'timeout', resumed_at: new Date().toISOString() })
    .eq('id', wait.id)

  if (!startNodeIds?.length) return finalizeRun(wait.run_id)

  if ((await getSubscriptionState(wait.organization_id)).locked) {
    await supabaseAdmin.from('workflow_waits').update({ status: 'cancelled' }).eq('id', wait.id)
    return finalizeRun(wait.run_id, 'Abonnement inactif : exécution arrêtée')
  }

  const { data: automation } = await supabaseAdmin
    .from('automations')
    .select('id, name, organization_id, nodes, edges, is_active')
    .eq('id', wait.automation_id)
    .maybeSingle()
  if (!automation || automation.is_active === false) return finalizeRun(wait.run_id)

  const ctx: WorkflowExecutionContext = { ...(wait.context as WorkflowExecutionContext), logs: [], pauses: [], runId: wait.run_id }
  patch(ctx)

  const config = await engineConfigFor(ctx)
  if (!config) return finalizeRun(wait.run_id, 'WhatsApp non configuré')

  let result = ctx
  let fatal: string | undefined
  try {
    result = await executeAutomationWorkflow(automation, ctx, config, { startNodeIds })
  } catch (e: any) {
    fatal = e?.message
  }
  await appendRunLogs(wait.run_id, result.logs)
  await persistPauses(wait.run_id, automation, result, result.pauses ?? [])
  await finalizeRun(wait.run_id, fatal ?? hasFailure(result))
}

/** Atomically claims a wait (prevents double resumes from concurrent webhooks / cron). */
async function claim(waitId: string, from: string[] = ['waiting']) {
  const { data } = await supabaseAdmin
    .from('workflow_waits')
    .update({ status: 'processing' })
    .eq('id', waitId)
    .in('status', from)
    .select('*')
  return data?.[0] ?? null
}

/** The question a tapped button belongs to. Its buttons stay in the conversation: they work after a first answer too. */
async function questionOf(conversationId: string, wamid: string) {
  const { data } = await supabaseAdmin
    .from('workflow_waits')
    .select('id, node_id, automation_id, run_id, steps:context->steps')
    .eq('conversation_id', conversationId)
    .eq('kind', 'reply')
    .order('created_at', { ascending: false })
    .limit(200)
  return data?.find((w) => (w.steps as Record<string, any> | null)?.[w.node_id]?.messageId === wamid) ?? null
}

/** The last question still waiting for an answer. */
async function openQuestion(conversationId: string) {
  const { data } = await supabaseAdmin
    .from('workflow_waits')
    .select('id, node_id, automation_id, run_id')
    .eq('conversation_id', conversationId)
    .eq('kind', 'reply')
    .eq('status', 'waiting')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  return data
}

/**
 * Called for every inbound customer message. Resumes the run waiting for it.
 * Returns true when the message was consumed by a waiting run (no new trigger then).
 */
export async function resumeFromIncoming(input: {
  conversationId: string
  text?: string
  flowToken?: string | null
  flowResponse?: Record<string, any> | null
  message?: { id?: string; text?: string; type?: string }
  /** The button tapped, and the message it belongs to */
  tapped?: { choiceId: string; wamid: string }
}): Promise<boolean> {
  let wait: any = null

  if (input.flowResponse) {
    if (input.flowToken) {
      const { data } = await supabaseAdmin
        .from('workflow_waits')
        .select('id')
        .eq('flow_token', input.flowToken)
        .eq('status', 'waiting')
        .maybeSingle()
      if (data) wait = await claim(data.id)
    }
    if (!wait) {
      // "Attendre la réponse du Flow" node: latest flow wait of the conversation
      const { data } = await supabaseAdmin
        .from('workflow_waits')
        .select('id')
        .eq('conversation_id', input.conversationId)
        .eq('kind', 'flow_response')
        .is('flow_token', null)
        .eq('status', 'waiting')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (data) wait = await claim(data.id)
    }
    if (!wait) return false
    await resumeWait(wait, 'next', (ctx) => {
      ctx.flowResponse = input.flowResponse!
      ctx.variables = { ...(ctx.variables ?? {}), ...input.flowResponse }
    })
    return true
  }

  const asked = input.tapped && (await questionOf(input.conversationId, input.tapped.wamid))
  const data = asked || (await openQuestion(input.conversationId))
  if (!data) return false
  const { data: automation } = await supabaseAdmin.from('automations').select('nodes, edges').eq('id', data.automation_id).maybeSingle()
  const question = (automation?.nodes as any[] | undefined)?.find((n) => n.id === data.node_id && n.data?.actionType === 'send_choices')
  const path = question && replyPath(question, (automation!.edges as any[]) ?? [], input.text ?? '', asked ? input.tapped!.choiceId : undefined)
  // Something else than a choice, with nothing planned for it: the question stays open
  // and the message goes on to the keywords, then to the assistant
  if (path && !path.known && !path.next.length) return false
  wait = await claim(data.id, asked ? ['waiting', 'resumed', 'timeout', 'cancelled'] : undefined)
  if (!wait) return false
  if (path) wait.next_node_ids = path.next
  // Back to an earlier question: the ones asked since are left behind
  if (asked) await supabaseAdmin.from('workflow_waits').update({ status: 'cancelled' }).eq('run_id', data.run_id).eq('kind', 'reply').eq('status', 'waiting')

  await resumeWait(wait, 'next', (ctx) => {
    ctx.message = input.message ?? { text: input.text }
    if (wait.save_as) ctx.variables = { ...(ctx.variables ?? {}), [wait.save_as]: input.text ?? '' }
  })
  // A choice that leads nowhere yet does not leave the customer without an answer
  return !path || path.next.length > 0
}

/** Scheduler: resumes finished delays and fires timeouts. */
export async function processDueWaits(limit = 50) {
  const { data: due } = await supabaseAdmin
    .from('workflow_waits')
    .select('id, kind')
    .eq('status', 'waiting')
    .lte('resume_at', new Date().toISOString())
    .order('resume_at', { ascending: true })
    .limit(limit)

  let resumed = 0
  for (const row of due ?? []) {
    const wait = await claim(row.id)
    if (!wait) continue
    try {
      await resumeWait(wait, wait.kind === 'delay' ? 'next' : 'timeout', () => {})
      resumed++
    } catch (e) {
      console.error('[Runtime] resume failed', row.id, e)
      await supabaseAdmin.from('workflow_waits').update({ status: 'waiting' }).eq('id', row.id)
    }
  }
  return { due: due?.length ?? 0, resumed }
}

/** Cancels pending waits of a conversation (e.g. a human agent takes over). */
export async function cancelConversationWaits(conversationId: string) {
  await supabaseAdmin
    .from('workflow_waits')
    .update({ status: 'cancelled' })
    .eq('conversation_id', conversationId)
    .eq('status', 'waiting')
}

/**
 * Fires active automations whose trigger matches a business event
 * (payment_confirmed / payment_failed / order_created...) for one contact.
 */
export async function triggerEventAutomations(input: {
  organizationId: string
  triggerType: string
  contactPhone: string
  contactId?: string | null
  conversationId?: string | null
  contactName?: string | null
  order?: Record<string, any>
  payment?: Record<string, any>
}) {
  const { data: automations } = await supabaseAdmin
    .from('automations')
    .select('*')
    .eq('organization_id', input.organizationId)
    .eq('is_active', true)

  if ((await getSubscriptionState(input.organizationId)).locked) return 0

  const matching = (automations ?? []).filter((a: any) => {
    const trigger = Array.isArray(a.nodes) ? a.nodes.find((n: any) => n.type === 'triggerNode') : null
    return (trigger?.data?.triggerType || a.trigger_type) === input.triggerType
  })
  if (!matching.length || !input.contactPhone) return 0

  let started = 0
  for (const auto of matching) {
    const ctx: WorkflowExecutionContext = {
      automationId: auto.id,
      organizationId: input.organizationId,
      conversationId: input.conversationId ?? undefined,
      contact: { id: input.contactId ?? undefined, phone: input.contactPhone, name: input.contactName ?? undefined },
      order: input.order,
      payment: input.payment,
      variables: {
        ...(input.order?.total_amount !== undefined ? { amount: input.order.total_amount } : {}),
        ...(input.order?.id ? { order_id: input.order.id } : {}),
      },
      steps: {},
      logs: [],
    }
    const config = await engineConfigFor({ ...ctx, phoneNumberId: auto.phone_number_id ?? undefined })
    if (!config) continue
    await startRun(auto, ctx, config, { triggerType: input.triggerType })
    started++
  }
  return started
}
