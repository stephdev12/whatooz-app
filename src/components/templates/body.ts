import { KNOWN_VARIABLES } from '@/lib/templates/recipes'
import type { TemplateDefinition, TemplateVariable } from '@/lib/templates/types'

/**
 * Meta numbers the variables: {{1}}, {{2}}. While editing, each keeps a stable name instead,
 * and the numbers are given back in reading order.
 */
const PIECE = /\{\{\s*([\w-]+)\s*\}\}/g

export function openBody(body: TemplateDefinition['body']): { text: string; variables: TemplateVariable[] } {
  const variables = (body.variables ?? []).map((v, i) => {
    const known = KNOWN_VARIABLES.find((k) => k.source === v.source)
    return { ...v, id: known?.source ?? (v.id || `info_${i + 1}`), label: v.label || known?.label || v.name?.replace(/_/g, ' ') || `Information ${v.position ?? i + 1}` }
  })
  const text = (body.text ?? '').replace(PIECE, (raw, name) => {
    let v = variables.find((x) => String(x.position) === name || x.name === name)
    if (!v) variables.push((v = { id: `info_${name}`, position: Number(name) || undefined, label: `Information ${name}`, example: '' }))
    return `{{ ${v.id} }}`
  })
  return { text, variables }
}

export function closeBody(text: string, variables: TemplateVariable[]): TemplateDefinition['body'] {
  const order: string[] = []
  const numbered = text.replace(PIECE, (_, id) => {
    if (!order.includes(id)) order.push(id)
    return `{{${order.indexOf(id) + 1}}}`
  })
  return {
    text: numbered.trimEnd(),
    parameterFormat: 'POSITIONAL',
    variables: order.map((id, i) => {
      const { name: _, ...v } = variables.find((x) => x.id === id) ?? { id, label: `Information ${i + 1}`, example: '' }
      return { ...v, position: i + 1 } as TemplateVariable
    }),
  }
}

export const usedIn = (text: string) => [...new Set([...text.matchAll(PIECE)].map((m) => m[1]))]
