import type { VisualComponent, VisualScreen } from './validator'

export interface FormField {
  name: string
  label: string
  type: string
  options: { id: string; title: string }[]
}

/** Questions of a form, in the words the person typed. */
export function formFields(flowJson: any): FormField[] {
  const found: FormField[] = []
  const add = (c: any, options: any) => {
    if (c?.name && c.type !== 'Form' && c.type !== 'Footer' && !found.some((f) => f.name === c.name))
      found.push({ name: c.name, label: String(c.label || c.name), type: c.type, options: Array.isArray(options) ? options.map((o: any) => ({ id: String(o.id), title: String(o.title ?? o.id) })) : [] })
  }
  const edited: VisualScreen[] | undefined = flowJson?._whatooz_visual_state
  if (edited?.length) edited.forEach((s) => s.components?.forEach((c: VisualComponent) => add(c, c.options)))
  else {
    const visit = (children: any[] | undefined) =>
      (children ?? []).forEach((c) => {
        add(c, c?.['data-source'])
        visit(c?.children)
        visit(c?.then)
        visit(c?.else)
      })
    ;(flowJson?.screens ?? []).forEach((s: any) => visit(s?.layout?.children))
  }
  return found
}
