'use client'

import React, { useCallback, useRef, useState, useEffect, DragEvent } from 'react'
import {
  ReactFlow,
  ReactFlowProvider,
  Controls,
  Background,
  BackgroundVariant,
  applyNodeChanges,
  applyEdgeChanges,
  addEdge,
  Connection,
  Edge,
  Node,
  NodeChange,
  EdgeChange,
  ReactFlowInstance,
  Panel,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { v4 as uuidv4 } from 'uuid'
import { useTheme } from 'next-themes'
import {
  Menu,
  X,
  Save,
  Maximize,
  Plus,
  Trash2,
  Play,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  RefreshCw,
} from 'lucide-react'
import { useOrganization } from '@/hooks/use-organization'
import { toast } from 'sonner'

import { Sidebar } from './sidebar'
import { PropertiesPanel } from './properties-panel'
import { TriggerNode } from './nodes/trigger-node'
import { ActionNode } from './nodes/action-node'
import { ConditionNode } from './nodes/condition-node'
import { DelayNode } from './nodes/delay-node'
import { WaitNode } from './nodes/wait-node'
import { FlowEdge } from './edges/flow-edge'
import { NodePicker } from './node-picker'
import { BuilderUIContext, type PickerTarget } from './builder-context'
import { BLOCKS, createNodeData, type BlockDef } from './node-catalog'
import { BuilderNode, BuilderEdge } from './types'

const nodeTypes = {
  triggerNode: TriggerNode,
  actionNode: ActionNode,
  conditionNode: ConditionNode,
  delayNode: DelayNode,
  waitNode: WaitNode,
}
const edgeTypes = { flow: FlowEdge }
const NODE_GAP_X = 220

interface CanvasProps {
  initialNodes?: BuilderNode[]
  initialEdges?: BuilderEdge[]
  onSave?: (nodes: BuilderNode[], edges: BuilderEdge[]) => void
}

export function Canvas({ initialNodes = [], initialEdges = [], onSave }: CanvasProps) {
  const reactFlowWrapper = useRef<HTMLDivElement>(null)
  const [nodes, setNodes] = useState<Node[]>(initialNodes)
  const [edges, setEdges] = useState<Edge[]>(initialEdges)
  const [reactFlowInstance, setReactFlowInstance] = useState<ReactFlowInstance | null>(null)
  const { resolvedTheme } = useTheme()

  // Sync initial nodes and edges when loaded asynchronously from parent
  useEffect(() => {
    if (initialNodes && initialNodes.length > 0) {
      setNodes(initialNodes)
    }
  }, [initialNodes])

  useEffect(() => {
    if (initialEdges && initialEdges.length > 0) {
      setEdges(initialEdges.map((e) => ({ ...e, type: 'flow', animated: false, style: undefined })))
    }
  }, [initialEdges])

  // Selected node state for properties panel
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)

  // Mobile sidebar state
  const [sidebarOpen, setSidebarOpen] = useState(false)

  // Test Runner state
  const { activeOrganization } = useOrganization()
  const [testModalOpen, setTestModalOpen] = useState(false)
  const [testingWorkflow, setTestingWorkflow] = useState(false)
  const [testResults, setTestResults] = useState<any[] | null>(null)
  const [testContactName, setTestContactName] = useState('Stephane')
  const [testContactPhone, setTestContactPhone] = useState('22501020304')
  const [testMessageText, setTestMessageText] = useState('Bonjour')

  const handleRunWorkflowTest = async () => {
    if (!activeOrganization) {
      toast.error('Aucune organisation active sélectionnée')
      return
    }
    setTestingWorkflow(true)
    setTestResults(null)
    try {
      const res = await fetch('/api/whatsapp/automations/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-organization-id': activeOrganization.id,
        },
        body: JSON.stringify({
          nodes,
          edges,
          testContact: { name: testContactName, phone: testContactPhone },
          testMessage: { text: testMessageText },
        }),
      })

      const data = await res.json()
      if (data.logs) {
        setTestResults(data.logs)
        const byNode = new Map<string, any>()
        for (const l of data.logs as any[]) byNode.set(l.nodeId, l)
        const waiting = new Set<string>((data.pauses ?? []).map((p: any) => p.nodeId))
        const trigger = nodes.find((n) => n.type === 'triggerNode')
        setNodes((nds) =>
          nds.map((n) => {
            const log = byNode.get(n.id)
            const status = waiting.has(n.id)
              ? 'waiting'
              : log
                ? log.status === 'failed' ? 'error' : 'success'
                : n.id === trigger?.id ? 'success' : 'idle'
            return { ...n, data: { ...n.data, executionStatus: status, executionError: log?.error } }
          })
        )
        const ranIds = new Set<string>([...byNode.keys(), ...(trigger ? [trigger.id] : [])])
        setEdges((eds) =>
          eds.map((e) => {
            const ran = ranIds.has(e.source) && (byNode.has(e.target) || waiting.has(e.target))
            return { ...e, data: { ...(e.data || {}), ran, label: ran ? '1 item' : undefined } }
          })
        )
      }

      if (data.success) {
        toast.success('Test du workflow terminé avec succès !')
      } else {
        toast.error(data.error || 'Des étapes ont échoué lors de l’exécution.')
      }
    } catch (e: any) {
      toast.error(`Erreur réseau : ${e.message}`)
    } finally {
      setTestingWorkflow(false)
    }
  }

  const onNodesChange = useCallback(
    (changes: NodeChange[]) => setNodes((nds) => applyNodeChanges(changes, nds)),
    []
  )

  const onEdgesChange = useCallback(
    (changes: EdgeChange[]) => setEdges((eds) => applyEdgeChanges(changes, eds)),
    []
  )

  const onConnect = useCallback(
    (params: Connection) =>
      setEdges((eds) =>
        addEdge(
          { ...params, type: 'flow' },
          eds
        )
      ),
    []
  )

  const onDragOver = useCallback((event: DragEvent) => {
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
  }, [])

  const onDrop = useCallback(
    (event: DragEvent) => {
      event.preventDefault()

      const rawData = event.dataTransfer.getData('application/reactflow')
      if (!rawData) return

      let dragData: any = {}
      try {
        dragData = JSON.parse(rawData)
      } catch (e) {
        dragData = { nodeType: rawData }
      }

      const { nodeType: type, label, subType: subtype } = dragData

      if (typeof type === 'undefined' || !type) return
      if (!reactFlowInstance || !reactFlowWrapper.current) return

      const position = reactFlowInstance.screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      })

      const block =
        BLOCKS.find((b) => b.nodeType === type && (b.subType ?? undefined) === (subtype ?? undefined)) ??
        BLOCKS.find((b) => b.nodeType === type)
      const newNode: BuilderNode = {
        id: uuidv4(),
        type,
        position,
        data: (block ? { ...createNodeData(block), ...(label ? { label } : {}) } : { label: label || type }) as any,
      }

      setNodes((nds) => nds.concat(newNode))
      setSelectedNodeId(newNode.id)
    },
    [reactFlowInstance]
  )

  const onNodeClick = useCallback((event: React.MouseEvent, node: Node) => {
    setSelectedNodeId(node.id)
  }, [])

  const onPaneClick = useCallback(() => {
    setSelectedNodeId(null)
  }, [])

  const updateNodeData = useCallback((nodeId: string, newData: any) => {
    setNodes((nds) =>
      nds.map((node) => {
        if (node.id === nodeId) {
          return {
            ...node,
            data: { ...node.data, ...newData },
          }
        }
        return node
      })
    )
  }, [])

  const deleteNode = useCallback((nodeId: string) => {
    setNodes((nds) => nds.filter((n) => n.id !== nodeId))
    setEdges((eds) => eds.filter((e) => e.source !== nodeId && e.target !== nodeId))
    setSelectedNodeId((curr) => (curr === nodeId ? null : curr))
  }, [])

  // ---- n8n-like quick add ("+" on outputs / edges / floating button) ----
  const [pickerTarget, setPickerTarget] = useState<PickerTarget | null>(null)

  const deleteEdge = useCallback((edgeId: string) => {
    setEdges((eds) => eds.filter((e) => e.id !== edgeId))
  }, [])

  const addBlockAt = useCallback(
    (block: BlockDef, target: PickerTarget | null) => {
      const id = uuidv4()
      let position = { x: 0, y: 0 }
      const newEdges: Edge[] = []

      if (target?.edgeId) {
        // Insert between two nodes: shift the downstream node to make room
        const edge = edges.find((e) => e.id === target.edgeId)
        const src = nodes.find((n) => n.id === edge?.source)
        const dst = nodes.find((n) => n.id === edge?.target)
        if (edge && src && dst) {
          position = { x: src.position.x + NODE_GAP_X, y: src.position.y }
          setNodes((nds) =>
            nds.map((n) => (n.position.x >= dst.position.x && n.id !== src.id ? { ...n, position: { ...n.position, x: n.position.x + NODE_GAP_X } } : n))
          )
          setEdges((eds) => eds.filter((e) => e.id !== edge.id))
          newEdges.push(
            { id: uuidv4(), source: src.id, sourceHandle: edge.sourceHandle, target: id, type: 'flow' },
            { id: uuidv4(), source: id, sourceHandle: block.nodeType === 'conditionNode' ? 'true' : null, target: dst.id, type: 'flow' }
          )
        }
      } else if (target?.sourceNodeId) {
        const src = nodes.find((n) => n.id === target.sourceNodeId)
        if (src) {
          const offsetY = target.sourceHandle === 'false' || target.sourceHandle === 'timeout' ? 150 : 0
          position = { x: src.position.x + NODE_GAP_X, y: src.position.y + offsetY }
          newEdges.push({ id: uuidv4(), source: src.id, sourceHandle: target.sourceHandle ?? null, target: id, type: 'flow' })
        }
      } else if (reactFlowInstance && reactFlowWrapper.current) {
        const r = reactFlowWrapper.current.getBoundingClientRect()
        position = reactFlowInstance.screenToFlowPosition({ x: r.left + r.width / 2 - 40, y: r.top + r.height / 2 - 40 })
      }

      const node = { id, type: block.nodeType, position, data: createNodeData(block) } as BuilderNode
      setNodes((nds) => nds.concat(node))
      if (newEdges.length) setEdges((eds) => eds.concat(newEdges))
      setSelectedNodeId(id)
    },
    [nodes, edges, reactFlowInstance]
  )

  const addFromPicker = useCallback(
    (block: BlockDef) => {
      const target = pickerTarget
      setPickerTarget(null)
      addBlockAt(block, target)
    },
    [pickerTarget, addBlockAt]
  )

  // Palette click: chain after the selected node when there is one
  const addBlock = useCallback(
    (block: BlockDef) =>
      addBlockAt(block, selectedNodeId && block.nodeType !== 'triggerNode' ? { sourceNodeId: selectedNodeId } : {}),
    [selectedNodeId, addBlockAt]
  )

  const builderUI = React.useMemo(
    () => ({ openPicker: (t: PickerTarget) => setPickerTarget(t), deleteEdge, addBlock }),
    [deleteEdge, addBlock]
  )
  const hasTrigger = nodes.some((n) => n.type === 'triggerNode')

  // Keyboard shortcut for deleting selected node
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedNodeId) {
        const activeTag = document.activeElement?.tagName?.toLowerCase()
        if (activeTag === 'input' || activeTag === 'textarea' || activeTag === 'select') {
          return
        }
        deleteNode(selectedNodeId)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [selectedNodeId, deleteNode])

  const handleSave = () => {
    if (onSave) {
      onSave(nodes as BuilderNode[], edges as BuilderEdge[])
    }
  }

  return (
    <div className="flex w-full h-[calc(100dvh-56px)] bg-background relative overflow-hidden select-none">
      <ReactFlowProvider>
      <BuilderUIContext.Provider value={builderUI}>
        {/* Sidebar palette */}
        <div
          className={`absolute inset-y-0 left-0 z-40 h-full transform transition-transform duration-300 md:relative md:translate-x-0 ${
            sidebarOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          <Sidebar />
          <button
            className="absolute top-4 right-4 md:hidden p-1.5 bg-background rounded-md text-muted-foreground hover:text-foreground border border-border"
            onClick={() => setSidebarOpen(false)}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Overlay when sidebar is open on mobile */}
        {sidebarOpen && (
          <div
            className="absolute inset-0 bg-black/20 z-30 md:hidden backdrop-blur-xs"
            onClick={() => setSidebarOpen(false)}
          />
        )}

        {/* Canvas Area */}
        <div className="flex-1 h-full relative" ref={reactFlowWrapper}>
          <div className="absolute top-4 left-4 z-10 md:hidden flex gap-2">
            <button
              onClick={() => setPickerTarget({})}
              aria-label="Ajouter une étape"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-[#fe5105] text-white shadow-[0_10px_24px_-8px_rgba(254,81,5,0.8)] active:scale-95"
            >
              <Plus className="h-5 w-5" />
            </button>
          </div>

          {/* Quick Action Top Bar */}
          <div className="absolute top-4 right-4 z-10 flex items-center gap-2">
            {selectedNodeId && (
              <button
                onClick={() => deleteNode(selectedNodeId)}
                className="flex items-center gap-1.5 bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20 px-3 py-1.5 rounded-lg text-xs font-medium hover:bg-rose-500/20 transition-all shadow-xs"
                title="Supprimer le bloc sélectionné"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Supprimer</span>
              </button>
            )}

            <button
              onClick={() => {
                setTestModalOpen(true)
                setTestResults(null)
              }}
              className="flex items-center gap-1.5 bg-secondary text-secondary-foreground border border-border px-3.5 py-1.5 rounded-lg text-xs font-semibold shadow-xs hover:bg-secondary/80 transition-all active:scale-95"
            >
              <Play className="w-3.5 h-3.5 text-primary" />
              <span>Tester le flux</span>
            </button>

            <button
              onClick={handleSave}
              className="flex items-center gap-1.5 bg-primary text-primary-foreground px-4 py-1.5 rounded-lg text-xs font-semibold shadow-sm hover:bg-primary/90 transition-all active:scale-95"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Sauvegarder</span>
            </button>
          </div>

          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onInit={setReactFlowInstance}
            onDrop={onDrop}
            onDragOver={onDragOver}
            onNodeClick={onNodeClick}
            onPaneClick={onPaneClick}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            defaultEdgeOptions={{ type: 'flow' }}
            fitView
            colorMode={resolvedTheme === 'dark' ? 'dark' : 'light'}
            className="bg-background"
          >
            <Controls showInteractive={false} position="bottom-left" className="!bg-card !border-border !shadow-sm !rounded-xl overflow-hidden" />
            {nodes.length === 0 && (
              <Panel position="top-center" className="!top-1/2 !-translate-y-1/2">
                <button
                  onClick={() => setPickerTarget({})}
                  className="group flex flex-col items-center gap-3 text-muted-foreground"
                >
                  <span className="flex h-24 w-24 items-center justify-center rounded-2xl border-2 border-dashed border-zinc-400/70 transition group-hover:border-[#fe5105] group-hover:text-[#fe5105]">
                    <Plus className="h-8 w-8" />
                  </span>
                  <span className="text-sm font-medium">Ajouter le déclencheur</span>
                  <span className="max-w-[240px] text-center text-xs">Ex. : quand un client envoie le mot « article »</span>
                </button>
              </Panel>
            )}
            <Background
              variant={BackgroundVariant.Dots}
              color="var(--border)"
              gap={20}
              size={1.2}
            />
          </ReactFlow>
        </div>

        {/* Properties Inspector Panel on the Right */}
        {selectedNodeId && nodes.find((n) => n.id === selectedNodeId) && (
          <div className="absolute inset-y-0 right-0 z-40 md:relative bg-card h-full w-full md:w-88 shadow-xl md:shadow-none border-l border-border">
            <PropertiesPanel
              selectedNode={nodes.find((n) => n.id === selectedNodeId) as BuilderNode}
              nodes={nodes}
              edges={edges}
              onUpdateNode={updateNodeData}
              onDeleteNode={deleteNode}
              onClose={() => setSelectedNodeId(null)}
            />
          </div>
        )}

        {/* Workflow Test Modal */}
        {testModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-150">
            <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-xl max-h-[85vh] flex flex-col overflow-hidden">
              {/* Modal Header */}
              <div className="p-4 border-b border-border flex items-center justify-between bg-muted/20">
                <div className="flex items-center gap-2">
                  <div className="p-2 rounded-lg bg-primary/10 text-primary">
                    <Play className="w-4 h-4 fill-primary" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-foreground">Tester le Workflow</h3>
                    <p className="text-xs text-muted-foreground">Simulez l'exécution du flux avec des données tests</p>
                  </div>
                </div>
                <button
                  onClick={() => setTestModalOpen(false)}
                  className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="p-4 overflow-y-auto space-y-4 flex-1">
                {/* Simulated Input Variables */}
                <div className="p-3 bg-muted/40 border border-border rounded-xl space-y-3">
                  <span className="text-[11px] font-bold text-foreground uppercase tracking-wider block">
                    Paramètres de la simulation
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <label className="text-xs text-muted-foreground">Nom du contact</label>
                      <input
                        type="text"
                        value={testContactName}
                        onChange={(e) => setTestContactName(e.target.value)}
                        className="w-full px-3 py-1.5 text-xs bg-background border border-border rounded-lg text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs text-muted-foreground">Numéro WhatsApp</label>
                      <input
                        type="text"
                        value={testContactPhone}
                        onChange={(e) => setTestContactPhone(e.target.value)}
                        className="w-full px-3 py-1.5 text-xs bg-background border border-border rounded-lg text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-mono"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs text-muted-foreground">Message entrant simulé</label>
                    <input
                      type="text"
                      value={testMessageText}
                      onChange={(e) => setTestMessageText(e.target.value)}
                      placeholder="Ex: Bonjour, PRIX, COMMANDE..."
                      className="w-full px-3 py-1.5 text-xs bg-background border border-border rounded-lg text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                  </div>
                </div>

                {/* Execution Results */}
                {testResults && (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-foreground uppercase tracking-wider">
                        Journal d'exécution ({testResults.length} étapes)
                      </span>
                    </div>

                    <div className="space-y-2">
                      {testResults.map((log: any, idx: number) => {
                        const isSuccess = log.status === 'success'
                        return (
                          <div
                            key={idx}
                            className={`p-3 rounded-xl border text-xs space-y-1.5 ${
                              isSuccess
                                ? 'bg-emerald-500/5 border-emerald-500/20 text-foreground'
                                : 'bg-rose-500/5 border-rose-500/20 text-rose-700 dark:text-rose-300'
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-1.5 font-semibold">
                                {isSuccess ? (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                                ) : (
                                  <AlertTriangle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                                )}
                                <span>Étape {idx + 1} : {log.action || log.nodeType}</span>
                              </div>
                              <span
                                className={`text-[10px] font-mono px-2 py-0.5 rounded-full ${
                                  isSuccess
                                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-bold'
                                    : 'bg-rose-500/15 text-rose-600 dark:text-rose-400 font-bold'
                                }`}
                              >
                                {isSuccess ? 'SUCCÈS' : 'ÉCHEC'}
                              </span>
                            </div>

                            {log.error && (
                              <p className="text-[11px] text-rose-600 dark:text-rose-400 font-mono bg-rose-500/10 p-2 rounded-lg break-words">
                                {log.error}
                              </p>
                            )}

                            {/* Special view for Payment link */}
                            {log.output?.checkoutUrl && (
                              <div className="pt-1">
                                <a
                                  href={log.output.checkoutUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 text-white rounded-lg text-xs font-semibold hover:bg-emerald-700 transition-colors shadow-xs"
                                >
                                  <span>Tester le lien de paiement généré</span>
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                              </div>
                            )}

                            {/* Special view for Telegram */}
                            {log.output?.result?.message_id && (
                              <p className="text-[10px] text-muted-foreground font-mono">
                                ✅ Telegram Message ID : {log.output.result.message_id}
                              </p>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Modal Footer */}
              <div className="p-3.5 border-t border-border bg-muted/20 flex items-center justify-end gap-2">
                <button
                  onClick={() => setTestModalOpen(false)}
                  className="px-3.5 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-semibold text-foreground transition-colors"
                >
                  Fermer
                </button>
                <button
                  onClick={handleRunWorkflowTest}
                  disabled={testingWorkflow}
                  className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-all active:scale-95 disabled:opacity-50 shadow-sm"
                >
                  {testingWorkflow ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Play className="w-3.5 h-3.5 fill-current" />
                  )}
                  <span>Lancer la simulation</span>
                </button>
              </div>
            </div>
          </div>
        )}
      <NodePicker
        open={!!pickerTarget}
        onClose={() => setPickerTarget(null)}
        onPick={addFromPicker}
        allowTriggers={!pickerTarget?.sourceNodeId && !pickerTarget?.edgeId && !hasTrigger}
      />
      </BuilderUIContext.Provider>
      </ReactFlowProvider>
    </div>
  )
}
