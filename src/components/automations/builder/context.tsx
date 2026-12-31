'use client'

import { createContext, useContext } from 'react'
import type { Token } from '@/components/ui/token-field'
import type { FormField } from '@/lib/whatsapp/flows/fields'
import type { BuilderEdge, BuilderNode } from './types'

/** Where a new step goes: at the end of an exit, or in the middle of a link. */
export type Spot = { source: string; exit?: string | null } | { edge: string }
export type StepState = 'running' | 'done' | 'failed'

export interface FormOption {
  id: string
  name: string
  published: boolean
  fields: FormField[]
}

export interface BuilderApi {
  organizationId: string
  automationId: string
  canEdit: boolean
  nodes: BuilderNode[]
  edges: BuilderEdge[]
  selected: string | null
  /** Path of the current try or of a past run */
  states: Record<string, StepState>
  spot: Spot | null
  /** Variables known at the selected step */
  tokens: Token[]
  forms: FormOption[]
  select: (id: string | null) => void
  addAt: (spot: Spot) => void
  update: (id: string, data: Record<string, unknown>) => void
  remove: (id: string) => void
  unlink: (edgeId: string) => void
}

const Context = createContext<BuilderApi | null>(null)
export const BuilderProvider = Context.Provider
export const useBuilder = () => useContext(Context)!
