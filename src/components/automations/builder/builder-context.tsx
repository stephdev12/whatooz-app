'use client'

import { createContext, useContext } from 'react'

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
  readOnly?: boolean
}

export const BuilderUIContext = createContext<BuilderUI>({
  openPicker: () => {},
  deleteEdge: () => {},
})

export const useBuilderUI = () => useContext(BuilderUIContext)
