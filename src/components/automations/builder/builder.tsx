'use client'

import '@xyflow/react/dist/style.css'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { applyNodeChanges, Background, BackgroundVariant, ReactFlow, ReactFlowProvider, useReactFlow, type FinalConnectionState, type NodeChange } from '@xyflow/react'
import { ChevronLeft, Minus, MoreHorizontal, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Confirm } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { Menu, MenuItem, MenuSeparator } from '@/components/ui/menu'
import { Switch } from '@/components/ui/switch'
import { useMedia } from '@/hooks/use-media'
import { api } from '@/lib/api'
import { arrange, BLOCKS, blockOf, problemOf, TILE, titleOf, type Block } from '@/lib/automations/blocks'
import { notify } from '@/lib/notify'
import { play } from '@/lib/sound'
import { cn } from '@/lib/utils'
import { BuilderProvider, type FormOption, type Spot, type StepState } from './context'
import { StepEdge } from './edge'
import { canLink, clean, connect, duplicate, insert, open as openGraph, removeStep, tokensAt, type GraphState } from './graph'
import { History } from './history'
import { StepNode } from './node'
import { Outline } from './outline'
import { PhoneLine, StepPanel } from './panel'
import { Picker } from './picker'
import { Side, type SideContent } from './side'
import { TryPanel } from './try-panel'
import type { BuilderEdge, BuilderNode } from './types'

export interface Automation {
  id: string
  name: string
  is_active: boolean
  phone_number_id: string | null
  nodes: BuilderNode[]
  edges: BuilderEdge[]
  unpublished: boolean
}
type Mode = 'step' | 'try' | 'history'

const nodeTypes = { triggerNode: StepNode, actionNode: StepNode, conditionNode: StepNode, delayNode: StepNode, waitNode: StepNode }
const FIT = { padding: 0.28, maxZoom: 1 }
const edgeTypes = { flow: StepEdge }
const same = (a: GraphState, b: GraphState) => JSON.stringify(clean(a)) === JSON.stringify(clean(b))

export function Builder(props: { automation: Automation; organizationId: string; canEdit: boolean; forms: FormOption[] }) {
  return (
    <ReactFlowProvider>
      <Inside {...props} />
    </ReactFlowProvider>
  )
}

function Inside({ automation, organizationId, canEdit, forms }: { automation: Automation; organizationId: string; canEdit: boolean; forms: FormOption[] }) {
  const router = useRouter()
  const flow = useReactFlow()
  const wide = useMedia('(min-width: 1024px)')
  const [graph, setGraph] = useState<GraphState>(() => openGraph(automation))
  const [name, setName] = useState(automation.name)
  const [phone, setPhone] = useState(automation.phone_number_id)
  const [active, setActive] = useState(automation.is_active)
  const [unpublished, setUnpublished] = useState(automation.unpublished)
  const [selected, setSelected] = useState<string | null>(null)
  const [spot, setSpot] = useState<Spot | null>(null)
  const [mode, setMode] = useState<Mode>('step')
  const [states, setStates] = useState<Record<string, StepState>>({})
  const [saving, setSaving] = useState<'idle' | 'busy' | 'saved' | 'failed'>('idle')
  const [busy, setBusy] = useState(false)
  const [tidying, setTidying] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const past = useRef<GraphState[]>([])
  const [canUndo, setCanUndo] = useState(false)

  // ── Saving ─────────────────────────────────────────────
  // One request at a time: the last state always wins
  const saved = useRef<GraphState>(graph)
  const latest = useRef<GraphState>(graph)
  latest.current = graph
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const patch = useCallback(
    (body: Record<string, unknown>) => {
      const work = queue.current.catch(() => {}).then(() => api('/api/whatsapp/automations', organizationId, { method: 'PATCH', body: { id: automation.id, ...body } }))
      queue.current = work
      return work
    },
    [automation.id, organizationId]
  )
  const saveGraph = useCallback(async () => {
    const now = latest.current
    if (!canEdit || same(now, saved.current)) return
    saved.current = now
    setSaving('busy')
    try {
      const { automation: row } = await patch({ graph: clean(now) })
      setUnpublished(row.unpublished)
      setSaving('saved')
    } catch (e: any) {
      saved.current = { nodes: [], edges: [] }
      setSaving('failed')
      notify.failed('Modifications non enregistrées', e.message)
    }
  }, [canEdit, patch])
  useEffect(() => {
    const timer = setTimeout(() => void saveGraph(), 700)
    return () => clearTimeout(timer)
  }, [graph, saveGraph])
  useEffect(() => {
    // Leaving right after a change must not lose it
    const flush = () => {
      if (!canEdit || same(latest.current, saved.current)) return
      saved.current = latest.current
      void fetch('/api/whatsapp/automations', { method: 'PATCH', keepalive: true, headers: { 'Content-Type': 'application/json', 'x-organization-id': organizationId }, body: JSON.stringify({ id: automation.id, graph: clean(latest.current) }) })
    }
    addEventListener('pagehide', flush)
    return () => {
      removeEventListener('pagehide', flush)
      flush()
    }
  }, [automation.id, canEdit, organizationId])

  // ── Changing the drawing ───────────────────────────────
  const change = useCallback((next: GraphState, options: { quiet?: boolean } = {}) => {
    if (!options.quiet) {
      past.current = [...past.current.slice(-49), latest.current]
      setCanUndo(true)
    }
    setGraph(next)
  }, [])
  const undo = useCallback(() => {
    const before = past.current.pop()
    setCanUndo(past.current.length > 0)
    if (before) setGraph(before)
  }, [])

  const reveal = useCallback(
    (id: string) => {
      const node = latest.current.nodes.find((n) => n.id === id)
      if (!node || !wide) return
      const box = document.querySelector('.react-flow')?.getBoundingClientRect()
      const place = flow.flowToScreenPosition({ x: node.position.x + TILE / 2, y: node.position.y + TILE / 2 })
      // Only when the panel or an edge hides it
      if (box && (place.x > box.right - 520 || place.x < box.left + 90 || place.y < box.top + 60 || place.y > box.bottom - 130)) {
        const { zoom } = flow.getViewport()
        void flow.setCenter(node.position.x + TILE / 2 + 190 / zoom, node.position.y + TILE / 2 + 20, { zoom, duration: 350 })
      }
    },
    [flow, wide]
  )
  const select = useCallback(
    (id: string | null) => {
      setSelected(id)
      setSpot(null)
      if (id) {
        setMode('step')
        requestAnimationFrame(() => reveal(id))
      }
    },
    [reveal]
  )
  const addAt = useCallback((next: Spot) => {
    setSelected(null)
    setMode('step')
    setSpot(next)
  }, [])
  const pick = (block: Block) => {
    if (!spot) return
    const next = insert(latest.current, block, spot)
    change({ nodes: next.nodes, edges: next.edges })
    play('drop')
    setTimeout(() => select(next.id), 0)
  }
  // Typing in one field is a single step back
  const typing = useRef<{ id: string; at: number }>({ id: '', at: 0 })
  const update = useCallback(
    (id: string, data: Record<string, unknown>) => {
      const again = typing.current.id === id && Date.now() - typing.current.at < 1500
      typing.current = { id, at: Date.now() }
      const { nodes, edges } = latest.current
      latest.current = { edges, nodes: nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...data } } : n)) }
      if (!again) {
        past.current = [...past.current.slice(-49), { nodes, edges }]
        setCanUndo(true)
      }
      setGraph(latest.current)
    },
    []
  )
  const remove = useCallback(
    (id: string) => {
      const node = latest.current.nodes.find((n) => n.id === id)
      if (!node || node.type === 'triggerNode') return
      play('off')
      change(removeStep(latest.current, id))
      setSelected(null)
    },
    [change]
  )
  const unlink = useCallback((edgeId: string) => change({ ...latest.current, edges: latest.current.edges.filter((e) => e.id !== edgeId) }), [change])
  const tidy = () => {
    setTidying(true)
    change({ ...graph, nodes: arrange(graph.nodes, graph.edges) })
    setTimeout(() => void flow.fitView({ ...FIT, duration: 400 }), 60)
    setTimeout(() => setTidying(false), 500)
  }

  useEffect(() => {
    if (!canEdit) return
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault()
        undo()
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selected) remove(selected)
      else if (e.key === 'Escape') {
        setSelected(null)
        setSpot(null)
        setMode('step')
      }
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [canEdit, remove, selected, undo])

  const dragged = useRef<GraphState | null>(null)
  const onNodesChange = useCallback((changes: NodeChange<BuilderNode>[]) => {
    const kept = changes.filter((c) => c.type === 'position' || c.type === 'dimensions')
    if (kept.length) setGraph((g) => ({ ...g, nodes: applyNodeChanges(kept, g.nodes) }))
  }, [])
  const onConnectEnd = (event: MouseEvent | TouchEvent, state: FinalConnectionState) => {
    // Dropped in the void: choose what goes there
    if (canEdit && !state.toNode && state.fromHandle?.type === 'source' && state.fromNode) addAt({ source: state.fromNode.id, exit: state.fromHandle.id ?? null })
    void event
  }

  // ── Turning on ─────────────────────────────────────────
  const run = async (body: { active?: boolean; publish?: boolean; discard?: boolean }) => {
    if (body.active || body.publish) {
      const problem = problemOf(graph.nodes, graph.edges)
      if (problem) {
        if (problem.nodeId) select(problem.nodeId)
        return notify.failed('Il manque quelque chose', problem.text)
      }
    }
    setBusy(true)
    if (body.active !== undefined) setActive(body.active)
    try {
      await saveGraph()
      const { automation: row } = await patch(body)
      setActive(row.is_active)
      setUnpublished(row.unpublished)
      if (body.discard) {
        const live = openGraph(row)
        saved.current = live
        past.current = []
        setCanUndo(false)
        setGraph(live)
        setSelected(null)
      }
      if (body.active) notify.done('Automatisation en marche')
      if (body.publish) notify.done('Modifications en ligne')
    } catch (e: any) {
      if (body.active !== undefined) setActive(!body.active)
      if (e.data?.nodeId) select(e.data.nodeId)
      notify.failed(e.message)
    } finally {
      setBusy(false)
    }
  }
  const destroy = async () => {
    setBusy(true)
    try {
      saved.current = latest.current
      await api(`/api/whatsapp/automations?id=${automation.id}`, organizationId, { method: 'DELETE' })
      router.push('/dashboard/automations')
    } catch (e: any) {
      notify.failed(e.message)
      setBusy(false)
    }
  }

  // ── Beside the drawing ─────────────────────────────────
  const node = graph.nodes.find((n) => n.id === selected)
  const focus = selected ?? (spot && 'source' in spot ? spot.source : null)
  const tokens = useMemo(() => tokensAt(focus, graph, forms), [focus, graph, forms])
  const close = () => {
    setSelected(null)
    setSpot(null)
    setMode('step')
  }
  const show = (next: Mode) => {
    if (mode === next) return close()
    setSelected(null)
    setSpot(null)
    setMode(next)
    // The whole path stays visible beside the panel
    if (wide) setTimeout(() => void flow.fitView({ padding: { left: 0.06, top: 0.15, bottom: 0.25, right: '440px' }, maxZoom: 1, duration: 400 }), 30)
  }
  const content: SideContent | null =
    mode === 'try'
      ? { key: 'try', title: 'Essayer', body: <TryPanel onStates={setStates} /> }
      : mode === 'history'
        ? { key: 'history', title: 'Historique', body: <History onStates={setStates} /> }
        : spot
          ? { key: 'pick', title: 'Ajouter une étape', body: <Picker onPick={pick} /> }
          : node
            ? {
                key: node.id,
                title: titleOf(node),
                heading: <Heading node={node} canEdit={canEdit} onRename={(label) => update(node.id, { label })} />,
                body: (
                  <fieldset disabled={!canEdit} className={cn('contents', !canEdit && '[&_[contenteditable]]:pointer-events-none')}>
                    <StepPanel key={node.id} node={node} phone={<PhoneLine value={phone} onChange={(id) => { setPhone(id); patch({ phoneNumberId: id }).catch((e) => notify.failed(e.message)) }} />} />
                  </fieldset>
                ),
                footer:
                  canEdit && node.type !== 'triggerNode' ? (
                    <>
                      <Button variant="ghost" size="sm" onClick={() => { const next = duplicate(graph, node.id); change(next); setTimeout(() => select(next.id), 0) }}>
                        <Icon name="copy" size={17} />Dupliquer
                      </Button>
                      <Button variant="ghost" size="sm" className="hover:text-destructive" onClick={() => remove(node.id)}>
                        <Icon name="trash" size={17} />Supprimer
                      </Button>
                    </>
                  ) : undefined,
              }
            : null

  const value = useMemo(
    () => ({ organizationId, automationId: automation.id, canEdit, nodes: graph.nodes, edges: graph.edges, selected, states, spot, tokens, forms, select, addAt, update, remove, unlink }),
    [organizationId, automation.id, canEdit, graph, selected, states, spot, tokens, forms, select, addAt, update, remove, unlink]
  )
  const drawnEdges = useMemo(() => graph.edges.map((e) => ({ ...e, type: 'flow' })), [graph.edges])
  const status = saving === 'busy' ? 'Enregistrement…' : saving === 'failed' ? 'Non enregistré' : saving === 'saved' ? 'Enregistré' : ''

  return (
    <BuilderProvider value={value}>
      <div className="flex h-full flex-col">
        <header className="z-30 flex h-16 shrink-0 items-center gap-2 px-3 lg:px-4">
          <Link href="/dashboard/automations" aria-label="Retour aux automatisations" className="press flex size-10 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary/70 hover:text-foreground">
            <ChevronLeft className="size-5" />
          </Link>
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <input
              value={name}
              readOnly={!canEdit}
              aria-label="Nom de l’automatisation"
              maxLength={120}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              onBlur={() => {
                const next = name.trim()
                if (!next) return setName(automation.name)
                if (next !== automation.name) patch({ name: next }).then(() => (automation.name = next), (e) => notify.failed(e.message))
              }}
              className="min-w-0 max-w-full truncate rounded-lg bg-transparent px-2 py-1 font-heading text-[16px] font-semibold tracking-tight outline-none [field-sizing:content] hover:bg-secondary/60 focus:bg-card"
            />
            <span role="status" className={cn('hidden text-[12.5px] sm:block', saving === 'failed' ? 'text-destructive' : 'text-muted-foreground')}>{status}</span>
          </div>

          {canEdit && (
            <div className="hidden items-center lg:flex">
              <Button variant="ghost" size="icon" aria-label="Annuler la dernière modification" title="Annuler" disabled={!canUndo} onClick={undo}><Icon name="undo" size={19} /></Button>
              <Button variant="ghost" size="icon" aria-label="Ranger" title="Ranger" onClick={tidy}><Icon name="layers" size={19} /></Button>
            </div>
          )}
          <Button variant="ghost" size="icon" aria-label="Historique" title="Historique" aria-pressed={mode === 'history'} className="aria-pressed:bg-secondary aria-pressed:text-foreground max-sm:hidden" onClick={() => show('history')}><Icon name="history" size={19} /></Button>
          <Button variant="secondary" className="max-sm:hidden" aria-pressed={mode === 'try'} onClick={() => show('try')}><Icon name="play" size={17} />Essayer</Button>
          {canEdit && active && unpublished && <Button loading={busy} onClick={() => void run({ publish: true })}>Publier</Button>}
          <Menu trigger={<Button variant="ghost" size="icon" aria-label="Plus" className={cn(!canEdit && 'sm:hidden')}><MoreHorizontal className="size-5" /></Button>}>
            <span className="sm:hidden">
              <MenuItem onClick={() => show('try')}><Icon name="play" size={18} />Essayer</MenuItem>
              <MenuItem onClick={() => show('history')}><Icon name="history" size={18} />Historique</MenuItem>
            </span>
            {canEdit && (
              <>
                <MenuItem className="lg:hidden" disabled={!canUndo} onClick={undo}><Icon name="undo" size={18} />Annuler la modification</MenuItem>
                {active && unpublished && <MenuItem onClick={() => void run({ discard: true })}><Icon name="refresh" size={18} />Revenir à la version en ligne</MenuItem>}
                <MenuSeparator />
                <MenuItem danger onClick={() => setDeleting(true)}><Icon name="trash" size={18} />Supprimer</MenuItem>
              </>
            )}
          </Menu>
          <Switch ariaLabel={active ? 'Arrêter l’automatisation' : 'Mettre en marche'} checked={active} disabled={!canEdit || busy} onCheckedChange={(on) => void run({ active: on })} className="ml-1" />
        </header>

        <div className="relative min-h-0 flex-1 overflow-hidden">
          {wide ? (
            <ReactFlow<BuilderNode, BuilderEdge>
              nodes={graph.nodes}
              edges={drawnEdges}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              onNodesChange={onNodesChange}
              onNodeDragStart={() => { dragged.current = latest.current }}
              onNodeDragStop={() => {
                if (dragged.current && !same(dragged.current, latest.current)) {
                  past.current = [...past.current.slice(-49), dragged.current]
                  setCanUndo(true)
                }
                dragged.current = null
              }}
              onConnect={(c) => {
                play('on')
                change(connect(latest.current, c.source, c.target, c.sourceHandle))
              }}
              onConnectEnd={onConnectEnd}
              isValidConnection={(c) => canLink(c.source, c.target, latest.current)}
              onPaneClick={close}
              nodesDraggable={canEdit}
              nodeDragThreshold={4}
              nodesFocusable={false}
              edgesFocusable={false}
              deleteKeyCode={null}
              selectionKeyCode={null}
              multiSelectionKeyCode={null}
              connectionRadius={34}
              connectionLineStyle={{ stroke: 'var(--brand)', strokeWidth: 2 }}
              panOnScroll
              minZoom={0.3}
              maxZoom={1.6}
              fitView
              fitViewOptions={FIT}
              proOptions={{ hideAttribution: true }}
              className={cn('!bg-transparent', tidying && '[&_.react-flow\\_\\_node]:transition-transform [&_.react-flow\\_\\_node]:duration-400 [&_.react-flow\\_\\_node]:ease-out')}
            >
              <Background variant={BackgroundVariant.Dots} gap={22} size={1.4} color="color-mix(in oklab, var(--foreground) 13%, transparent)" />
              <div className="absolute bottom-4 left-4 z-10 flex items-center rounded-full bg-card p-1 shadow-card ring-1 ring-border">
                <Button variant="ghost" size="icon-sm" aria-label="Réduire" onClick={() => void flow.zoomOut({ duration: 180 })}><Minus className="size-4" /></Button>
                <Button variant="ghost" size="icon-sm" aria-label="Tout voir" title="Tout voir" onClick={() => void flow.fitView({ ...FIT, duration: 350 })}><Icon name="target" size={17} /></Button>
                <Button variant="ghost" size="icon-sm" aria-label="Agrandir" onClick={() => void flow.zoomIn({ duration: 180 })}><Plus className="size-4" /></Button>
              </div>
            </ReactFlow>
          ) : (
            <Outline />
          )}
          <Side content={content} onClose={close} />
        </div>
      </div>
      <Confirm open={deleting} onOpenChange={setDeleting} title={`Supprimer « ${name} » ?`} description="Les clients en attente dans ce parcours ne recevront plus la suite." action="Supprimer" loading={busy} onConfirm={() => void destroy()} />
    </BuilderProvider>
  )
}

function Heading({ node, canEdit, onRename }: { node: BuilderNode; canEdit: boolean; onRename: (label: string) => void }) {
  const block = blockOf(node) ?? BLOCKS[0]
  return (
    <div className="flex items-center gap-2.5">
      <Icon name={block.icon} tone={block.tone} size={26} />
      <input
        key={node.id}
        defaultValue={titleOf(node)}
        readOnly={!canEdit}
        aria-label="Nom de l’étape"
        maxLength={60}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        onBlur={(e) => {
          const text = e.target.value.trim()
          if (text !== titleOf(node)) onRename(text === block.label ? '' : text)
          if (!text) e.target.value = block.label
        }}
        className="min-w-0 flex-1 rounded-lg bg-transparent px-1.5 py-1 font-heading text-[16px] font-semibold tracking-tight outline-none hover:bg-secondary/60 focus:bg-secondary/60"
      />
    </div>
  )
}
