import React from 'react'
import type { NodeProps } from '@xyflow/react'
import { NodeShell } from './node-shell'
import { blockForNode, nodeSubtitle } from '../node-catalog'

export function TriggerNode({ id, data, selected }: NodeProps) {
  const d = data as any
  const block = blockForNode('triggerNode', d)
  return (
    <NodeShell
      nodeId={id}
      shape="trigger"
      hasInput={false}
      icon={block?.icon(34)}
      accent={block?.accent}
      title={d.label || block?.label || 'Déclencheur'}
      subtitle={nodeSubtitle('triggerNode', d)}
      selected={selected}
      status={d.executionStatus}
      statusMessage={d.executionError}
    />
  )
}
