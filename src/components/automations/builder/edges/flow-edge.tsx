'use client'

import React, { useState } from 'react'
import { BaseEdge, EdgeLabelRenderer, getBezierPath, type EdgeProps } from '@xyflow/react'
import { Plus, Trash2 } from 'lucide-react'
import { useBuilderUI } from '../builder-context'

/**
 * n8n-like connection: smooth bezier, green when it carried data in the last
 * test run (with its label), hover/tap actions to insert a step or delete.
 */
export function FlowEdge({
  id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, markerEnd, selected, data,
}: EdgeProps) {
  const { openPicker, deleteEdge, readOnly } = useBuilderUI()
  const [hover, setHover] = useState(false)
  const [path, labelX, labelY] = getBezierPath({
    sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, curvature: 0.35,
  })
  const ran = (data as any)?.ran as boolean | undefined
  const label = (data as any)?.label as string | undefined
  const stroke = ran ? '#10b981' : selected ? '#fe5105' : 'var(--edge-color, #9ca3af)'
  const showActions = !readOnly && (hover || selected)

  return (
    <>
      <BaseEdge id={id} path={path} markerEnd={markerEnd} style={{ stroke, strokeWidth: ran || selected ? 2.25 : 1.75 }} />
      {/* wide invisible path = comfortable hover / tap target on mobile */}
      <path
        d={path}
        fill="none"
        stroke="transparent"
        strokeWidth={24}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        style={{ pointerEvents: 'stroke' }}
      />
      <EdgeLabelRenderer>
        <div
          className="nodrag nopan pointer-events-auto absolute flex items-center gap-1"
          style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
          onMouseEnter={() => setHover(true)}
          onMouseLeave={() => setHover(false)}
        >
          {showActions ? (
            <>
              <button
                aria-label="Insérer une étape"
                onClick={() => openPicker({ edgeId: id })}
                className="flex h-6 w-6 items-center justify-center rounded-md border border-border bg-background text-muted-foreground shadow-sm hover:border-[#fe5105] hover:text-[#fe5105]"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
              <button
                aria-label="Supprimer la connexion"
                onClick={() => deleteEdge(id)}
                className="flex h-6 w-6 items-center justify-center rounded-md border border-border bg-background text-muted-foreground shadow-sm hover:border-red-500 hover:text-red-500"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </>
          ) : label ? (
            <span className="rounded px-1 text-[10px] font-medium text-muted-foreground" style={{ background: 'var(--background)' }}>
              {label}
            </span>
          ) : null}
        </div>
      </EdgeLabelRenderer>
    </>
  )
}
