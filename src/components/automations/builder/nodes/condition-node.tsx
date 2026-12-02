import React from 'react'
import type { NodeProps } from '@xyflow/react'
import { NodeShell } from './node-shell'
import { blockForNode } from '../node-catalog'

const OPS: Record<string, string> = {
  equals: '=', not_equals: '≠', contains: 'contient', not_contains: 'ne contient pas', starts_with: 'commence par',
  ends_with: 'finit par', greater_than: '>', less_than: '<', exists: 'existe', empty: 'est vide', not_empty: 'non vide',
}

export function ConditionNode({ id, data, selected }: NodeProps) {
  const d = data as any
  const block = blockForNode('conditionNode', d)
  const field = String(d.conditionField || '').split('.').pop()
  const subtitle = field ? `${field} ${OPS[d.conditionType] ?? ''} ${d.conditionValue ?? ''}`.trim() : 'if'
  return (
    <NodeShell
      nodeId={id}
      icon={block?.icon(34)}
      accent={block?.accent}
      title={d.label || 'Si / Sinon'}
      subtitle={subtitle}
      selected={selected}
      status={d.executionStatus}
      statusMessage={d.executionError}
      outputs={[{ id: 'true', label: 'vrai', tone: 'success' }, { id: 'false', label: 'faux', tone: 'danger' }]}
    />
  )
}
