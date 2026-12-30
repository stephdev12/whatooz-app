export interface FormField {
  name: string
  label: string
  type: string
  options: { id: string; title: string }[]
}

/** Questions of a form, read from what is sent to Meta. */
export function formFields(flowJson: any): FormField[] {
  const found: FormField[] = []
  const visit = (children: any[] | undefined) =>
    (children ?? []).forEach((c) => {
      if (c?.name && c.type !== 'Form') {
        const options = Array.isArray(c['data-source']) ? c['data-source'].map((o: any) => ({ id: String(o.id), title: String(o.title ?? o.id) })) : []
        found.push({ name: c.name, label: String(c.label ?? c.name), type: c.type, options })
      }
      visit(c?.children)
      visit(c?.then)
      visit(c?.else)
    })
  ;(flowJson?.screens ?? []).forEach((s: any) => visit(s?.layout?.children))
  return found.filter((f, i) => found.findIndex((x) => x.name === f.name) === i)
}
