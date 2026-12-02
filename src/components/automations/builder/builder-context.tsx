'use client'

import { createContext, useContext } from 'react'
import type { BlockDef } from './node-catalog'

export interface PickerTarget {
  /** Node to connect from (absent = free add on the canvas) */
  sourceNodeId?: string
  sourceHandle?: string | null
  /** Edge to split (insert between two nodes) */
  edgeId?: string
}

interface BuilderUI {
  openPicker: (target: PickerTarget) => void
  deleteEdge: (edgeId: string) => void
  /** Adds a block (palette click): after the selected node, or at the canvas center */
  addBlock?: (block: BlockDef) => void
  readOnly?: boolean
}

export const BuilderUIContext = createContext<BuilderUI>({
  openPicker: () => {},
  deleteEdge: () => {},
})

export const useBuilderUI = () => useContext(BuilderUIContext)
