import React from 'react'
import type { NodeProps } from '@xyflow/react'
import { NodeShell } from './node-shell'
import { blockForNode, nodeSubtitle } from '../node-catalog'

export function DelayNode({ id, data, selected }: NodeProps) {
  const d = data as any
  const block = blockForNode('delayNode', d)
  return (
    <NodeShell
      nodeId={id}
      shape="circle"
      icon={block?.icon(30)}
      accent={block?.accent}
      title={d.label || 'Patienter'}
      subtitle={nodeSubtitle('delayNode', d)}
      selected={selected}
      status={d.executionStatus}
      statusMessage={d.executionError}
    />
  )
}
