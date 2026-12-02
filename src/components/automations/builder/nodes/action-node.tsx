import React from 'react'
import type { NodeProps } from '@xyflow/react'
import { NodeShell, type OutputDef } from './node-shell'
import { blockForNode, nodeSubtitle } from '../node-catalog'

export function ActionNode({ id, data, selected }: NodeProps) {
  const d = data as any
  const block = blockForNode('actionNode', d)
  // "Envoyer un Flow" waits for the submission: answer / no answer outputs
  const outputs: OutputDef[] =
    d.actionType === 'send_flow' && d.waitForResponse !== false
      ? [{ id: 'next', label: 'réponse', tone: 'success' }, { id: 'timeout', label: 'sans réponse', tone: 'muted' }]
      : [{}]
  return (
    <NodeShell
      nodeId={id}
      icon={block?.icon(36)}
      accent={block?.accent}
      title={d.label || block?.label || 'Action'}
      subtitle={nodeSubtitle('actionNode', d)}
      selected={selected}
      status={d.executionStatus}
      statusMessage={d.executionError}
      outputs={outputs}
    />
  )
}
