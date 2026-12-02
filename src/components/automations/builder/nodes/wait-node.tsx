import React from 'react'
import type { NodeProps } from '@xyflow/react'
import { NodeShell } from './node-shell'
import { blockForNode } from '../node-catalog'

export function WaitNode({ id, data, selected }: NodeProps) {
  const d = data as any
  const block = blockForNode('waitNode', d)
  return (
    <NodeShell
      nodeId={id}
      shape="circle"
      icon={block?.icon(30)}
      accent={block?.accent}
      title={d.label || 'Attendre la réponse'}
      subtitle={d.saveAs ? `→ {{ ${d.saveAs} }}` : 'attente réponse'}
      selected={selected}
      status={d.executionStatus}
      statusMessage={d.executionError}
      outputs={[{ id: 'next', label: 'réponse', tone: 'success' }, { id: 'timeout', label: 'sans réponse', tone: 'muted' }]}
    />
  )
}
