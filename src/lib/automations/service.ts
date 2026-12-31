import { z } from 'zod'
import { checkQuota, getSubscriptionState } from '@/lib/quota'
import { supabaseAdmin } from '@/lib/supabase/admin'
import type { BuilderEdge, BuilderNode } from '@/components/automations/builder/types'
import { problemOf } from './blocks'

const Node = z.object({
  id: z.string().min(1).max(80),
  type: z.enum(['triggerNode', 'actionNode', 'conditionNode', 'delayNode', 'waitNode']),
  position: z.object({ x: z.number(), y: z.number() }),
  data: z.record(z.string(), z.unknown()),
})
const Edge = z.object({
  id: z.string().min(1).max(80),
  source: z.string(),
  target: z.string(),
  sourceHandle: z.string().nullish(),
})
export const Graph = z.object({ nodes: z.array(Node).max(120), edges: z.array(Edge).max(240) })
export type Graph = { nodes: BuilderNode[]; edges: BuilderEdge[] }

export class AutomationError extends Error {
  constructor(message: string, readonly status = 400, readonly nodeId?: string) {
    super(message)
  }
}

const COLUMNS = 'id, name, is_active, trigger_type, trigger_value, action_type, action_payload, nodes, edges, draft, phone_number_id, executions_count, created_at, updated_at'

/** Automations from before the builder held a single action: they open as two steps. */
function graphOf(row: any): Graph {
  if (row.nodes?.length) return { nodes: row.nodes, edges: row.edges ?? [] }
  const p = row.action_payload ?? {}
  const node = (id: string, type: string, x: number, data: Record<string, unknown>) => ({ id, type, position: { x, y: 0 }, data }) as unknown as BuilderNode
  const trigger = node('trigger', 'triggerNode', 0, { triggerType: row.trigger_type === 'custom' ? 'keyword' : row.trigger_type, triggerValue: row.trigger_value ?? '' })
  if (!row.action_type || row.action_type === 'custom') return { nodes: [trigger], edges: [] }
  const action = node('action', 'actionNode', 190, { actionType: row.action_type === 'send_text' ? 'send_message' : row.action_type, actionPayload: p, flowId: p.flow_id, templateId: p.template_name })
  return { nodes: [trigger, action], edges: [{ id: 'first', source: 'trigger', target: 'action' }] }
}

const view = ({ draft, action_payload: _p, action_type: _a, ...row }: any) => {
  const live = graphOf({ ...row, action_payload: _p, action_type: _a })
  return { ...row, ...(draft?.nodes ? { nodes: draft.nodes, edges: draft.edges ?? [] } : live), unpublished: Boolean(draft?.nodes) }
}

export async function listAutomations(organizationId: string) {
  const { data, error } = await supabaseAdmin.from('automations').select(COLUMNS).eq('organization_id', organizationId).order('updated_at', { ascending: false })
  if (error) throw new AutomationError('Automatisations indisponibles', 500)
  return data.map(view)
}

export async function getAutomation(organizationId: string, id: string) {
  const { data } = await supabaseAdmin.from('automations').select(COLUMNS).eq('organization_id', organizationId).eq('id', id).maybeSingle()
  if (!data) throw new AutomationError('Automatisation introuvable', 404)
  return data
}

/** What the trigger looks for, also kept in columns for the lists. */
const triggerOf = (nodes: BuilderNode[]) => {
  const d = nodes.find((n) => n.type === 'triggerNode')?.data as any
  return { trigger_type: d?.triggerType ?? 'keyword', trigger_value: String(d?.triggerValue ?? '').trim() || null }
}

const live = (graph: Graph) => ({ nodes: graph.nodes, edges: graph.edges, draft: null, action_type: 'custom', action_payload: {}, ...triggerOf(graph.nodes) })

async function assertCanRun(organizationId: string, graph: Graph) {
  const problem = problemOf(graph.nodes, graph.edges)
  if (problem) throw new AutomationError(problem.text, 422, problem.nodeId)
  if ((await getSubscriptionState(organizationId)).locked) throw new AutomationError('Votre essai est terminé. Choisissez un forfait pour l’activer.', 402)
}

export async function createAutomation(organizationId: string, input: { name: string } & Graph) {
  const { data, error } = await supabaseAdmin
    .from('automations')
    .insert({ organization_id: organizationId, name: input.name.trim().slice(0, 120) || 'Nouvelle automatisation', is_active: false, ...live(input) })
    .select('id')
    .single()
  if (error) throw new AutomationError('Automatisation non créée', 500)
  return data.id as string
}

/**
 * Saves changes. On a live automation they stay a draft until `publish`,
 * so customers never go through a half-edited version.
 */
export async function updateAutomation(
  organizationId: string,
  id: string,
  input: { name?: string; graph?: Graph; phoneNumberId?: string | null; active?: boolean; publish?: boolean; discard?: boolean }
) {
  const current = await getAutomation(organizationId, id)
  const row: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (input.name?.trim()) row.name = input.name.trim().slice(0, 120)
  if (input.phoneNumberId !== undefined) {
    if (input.phoneNumberId) {
      const { data } = await supabaseAdmin.from('whatsapp_config').select('id').eq('organization_id', organizationId).eq('phone_number_id', input.phoneNumberId).maybeSingle()
      if (!data) throw new AutomationError('Numéro inconnu')
    }
    row.phone_number_id = input.phoneNumberId
  }

  const latest: Graph = input.graph ?? (!input.discard && current.draft?.nodes ? current.draft : graphOf(current))
  if (input.discard) row.draft = null
  if (input.active === true || input.publish) {
    await assertCanRun(organizationId, latest)
    if (input.active && !current.is_active) {
      const quota = await checkQuota(organizationId, 'automations')
      if (!quota.allowed) throw new AutomationError(quota.error ?? 'Limite du forfait atteinte', 403)
    }
    Object.assign(row, live(latest))
  } else if (input.graph) {
    Object.assign(row, current.is_active ? { draft: input.graph } : live(input.graph))
  }
  if (input.active !== undefined) row.is_active = input.active

  const { data, error } = await supabaseAdmin.from('automations').update(row).eq('id', id).eq('organization_id', organizationId).select(COLUMNS).single()
  if (error) throw new AutomationError('Modification non enregistrée', 500)
  return view(data)
}
