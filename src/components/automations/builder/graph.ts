import type { Token } from '@/components/ui/token-field'
import { arrange, blockOf, exitsOf, EXIT, GAP, heightOf, reach, TILE, TOKENS, tokenLabel, type Block } from '@/lib/automations/blocks'
import type { FormOption, Spot } from './context'
import type { BuilderEdge, BuilderNode } from './types'

export interface GraphState {
  nodes: BuilderNode[]
  edges: BuilderEdge[]
}

const uid = () => crypto.randomUUID()

/** Everything after a step. */
export function after(id: string, edges: BuilderEdge[]) {
  const seen = new Set<string>()
  const queue = [id]
  while (queue.length) {
    const from = queue.pop()!
    for (const e of edges) if (e.source === from && !seen.has(e.target)) queue.push((seen.add(e.target), e.target))
  }
  return seen
}

const before = (id: string, edges: BuilderEdge[]) => {
  const flipped = edges.map((e) => ({ ...e, source: e.target, target: e.source }))
  return after(id, flipped)
}

const link = (source: string, target: string, exit?: string | null): BuilderEdge => ({ id: uid(), source, target, sourceHandle: exit ?? null })
const firstExit = (node: BuilderNode) => exitsOf(node)?.[0][0] ?? null

export function exitPoint(node: BuilderNode, exit?: string | null) {
  const exits = exitsOf(node)
  const index = exits ? Math.max(0, exits.findIndex(([id]) => id === exit)) : -1
  return index < 0 ? 0 : (2 * index - 1) * EXIT
}

function freePlace(nodes: BuilderNode[], x: number, y: number) {
  while (nodes.some((n) => Math.abs(n.position.x - x) < 120 && y > n.position.y - 130 && y < n.position.y + heightOf(n) - TILE + 130)) y += GAP.y
  return { x, y }
}

export function insert({ nodes, edges }: GraphState, block: Block, spot: Spot): GraphState & { id: string } {
  const node = { id: uid(), type: block.type, position: { x: 0, y: 0 }, data: block.make() } as BuilderNode
  // Two replies kept under the same name would replace each other
  const { saveAs } = node.data
  if (saveAs) {
    const used = new Set(nodes.map((n) => n.data.saveAs))
    for (let i = 2; used.has(node.data.saveAs); i++) node.data.saveAs = `${saveAs}_${i}`
  }
  if ('edge' in spot) {
    const cut = edges.find((e) => e.id === spot.edge)
    const target = cut && nodes.find((n) => n.id === cut.target)
    if (cut && target) {
      const pushed = after(cut.source, [cut, ...edges.filter((e) => e.source !== cut.source)])
      const source = nodes.find((n) => n.id === cut.source)!
      node.position = { x: Math.max(source.position.x + reach(source), target.position.x - (target.position.x - source.position.x > GAP.x * 1.7 ? GAP.x : 0)), y: target.position.y }
      const need = node.position.x + reach(node) - target.position.x
      return {
        id: node.id,
        nodes: [...nodes.map((n) => (need > 0 && pushed.has(n.id) ? { ...n, position: { ...n.position, x: n.position.x + need } } : n)), node],
        edges: [...edges.filter((e) => e.id !== cut.id), link(cut.source, node.id, cut.sourceHandle), link(node.id, cut.target, firstExit(node))],
      }
    }
  }
  const at = spot as { source: string; exit?: string | null }
  const source = nodes.find((n) => n.id === at.source)!
  const lane = exitPoint(source, at.exit)
  // The first exit goes straight, each other one a row lower
  const rank = Math.max(0, exitsOf(source)?.findIndex(([exit]) => exit === at.exit) ?? 0)
  node.position = freePlace(nodes, source.position.x + reach(source), source.position.y + (rank ? EXIT + rank * GAP.y : lane))
  return { id: node.id, nodes: [...nodes, node], edges: [...edges, link(source.id, node.id, at.exit)] }
}

/** Takes a step out and joins what was around it. */
export function removeStep({ nodes, edges }: GraphState, id: string): GraphState {
  const node = nodes.find((n) => n.id === id)
  if (!node || node.type === 'triggerNode') return { nodes, edges }
  const next = edges.find((e) => e.source === id && (e.sourceHandle ?? null) === firstExit(node)) ?? edges.find((e) => e.source === id)
  return {
    nodes: nodes.filter((n) => n.id !== id),
    edges: edges.flatMap((e) => {
      if (e.source === id) return []
      if (e.target !== id) return [e]
      return next && !edges.some((x) => x.source === e.source && x.target === next.target) ? [{ ...e, id: uid(), target: next.target }] : []
    }),
  }
}

export function duplicate({ nodes, edges }: GraphState, id: string): GraphState & { id: string } {
  const node = nodes.find((n) => n.id === id)!
  const copy: BuilderNode = { ...node, id: uid(), data: structuredClone(node.data), position: freePlace(nodes, node.position.x + GAP.x / 2, node.position.y + GAP.y) }
  return { id: copy.id, nodes: [...nodes, copy], edges }
}

/** A link never goes back to an earlier step: the customer would turn in circles. */
export const canLink = (source: string, target: string, { nodes, edges }: GraphState) =>
  source !== target && nodes.find((n) => n.id === target)?.type !== 'triggerNode' && !after(target, edges).has(source) && !edges.some((e) => e.source === source && e.target === target)

export const connect = ({ nodes, edges }: GraphState, source: string, target: string, exit?: string | null): GraphState => ({
  nodes,
  edges: [...edges.filter((e) => !(e.source === source && (e.sourceHandle ?? null) === (exit ?? null))), link(source, target, exit)],
})

/** Exits that lead nowhere yet. */
export const openExits = (node: BuilderNode, edges: BuilderEdge[]): [id: string | null, label: string | null][] =>
  (exitsOf(node) ?? ([[null, null]] as [string | null, string | null][])).filter(([id]) => !edges.some((e) => e.source === node.id && (e.sourceHandle ?? null) === id))

/** What is known when a step runs, from the steps before it. */
export function tokensAt(id: string | null, { nodes, edges }: GraphState, forms: FormOption[]): Token[] {
  const list: Token[] = ['contact.first_name', 'contact.name', 'contact.phone', 'message.text'].map((path) => ({ path, label: TOKENS[path] }))
  if (!id) return list
  const add = (path: string, label = tokenLabel(path)) => list.some((t) => t.path === path) || list.push({ path, label })
  const past = before(id, edges)
  for (const n of nodes) {
    if (!past.has(n.id)) continue
    const d = n.data as any
    const form = n.type === 'triggerNode' && d.triggerType === 'flow_completed' ? d.triggerValue : d.actionType === 'send_flow' ? d.flowId : null
    if (form) forms.find((f) => f.id === form)?.fields.forEach((f) => add(f.name, f.label))
    if (n.type === 'triggerNode' && ['order_created', 'payment_confirmed', 'payment_failed'].includes(d.triggerType)) add('order.total', 'Montant')
    if ((n.type === 'waitNode' || d.actionType === 'send_choices') && d.saveAs) add(d.saveAs)
    if (d.actionType === 'create_saspay_payment') add('payment_url')
    if (d.actionType === 'google_sheets' && d.actionPayload?.sheetsOperation === 'read_rows') add('sheet_found')
  }
  add('date')
  return list
}

/** What is saved: neither sizes nor what is selected. Links of exits that no longer exist go away. */
export function clean({ nodes, edges }: GraphState): GraphState {
  const exits = new Map(nodes.map((n) => [n.id, exitsOf(n)?.map(([id]) => id) ?? null]))
  return {
    nodes: nodes.map(({ id, type, position, data }) => ({ id, type, position: { x: Math.round(position.x), y: Math.round(position.y) }, data })),
    edges: edges
      .filter((e) => exits.has(e.source) && exits.has(e.target))
      // The path of a choice taken out goes with it
      .filter((e) => !exits.get(e.source)?.includes('other') || exits.get(e.source)!.includes(e.sourceHandle ?? ''))
      .map(({ id, source, target, sourceHandle }) => {
        const known = exits.get(source)
        return { id, source, target, sourceHandle: known ? (known.includes(sourceHandle ?? '') ? sourceHandle : known[0]) : null }
      }),
  }
}

/** Older automations were laid out for larger steps: they are arranged on first opening. */
export function open(graph: GraphState): GraphState {
  const tidy = clean(graph)
  const crowded = tidy.nodes.some((a, i) => tidy.nodes.some((b, j) => j > i && Math.abs(a.position.x - b.position.x) < 110 && Math.abs(a.position.y - b.position.y) < 110))
  const wide = tidy.nodes.some((n) => (n.data as any).executionStatus !== undefined || n.data.label !== undefined)
  return crowded || wide ? { ...tidy, nodes: arrange(tidy.nodes, tidy.edges) } : tidy
}

export const blockLabel = (n: BuilderNode) => blockOf(n)?.label ?? 'Étape'
