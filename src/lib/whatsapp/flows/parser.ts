import type { FlowVersion } from './registry'
import type { VisualComponent, VisualScreen } from './validator'

const TEXTS = ['TextHeading', 'TextSubheading', 'TextBody', 'TextCaption']
const CHOICES = ['Dropdown', 'RadioButtons', 'RadioButtonsGroup', 'CheckboxGroup']
/** Longest names Meta accepts on the field itself */
export const LABEL_LIMIT: Record<string, number> = { TextInput: 20, TextArea: 20, Dropdown: 20, RadioButtons: 30, RadioButtonsGroup: 30, CheckboxGroup: 30, DatePicker: 40, Footer: 35, TextHeading: 80 }
/** A file answer cannot travel from page to page: the last one reads it where it was given */
export const isPicker = (c: { type: string }) => c.type === 'PhotoPicker' || c.type === 'DocumentPicker'
const SHORT_NAME: Record<string, string> = { Dropdown: 'Choisir', RadioButtons: 'Votre choix', RadioButtonsGroup: 'Votre choix', CheckboxGroup: 'Vos choix' }

const isQuestion = (c: VisualComponent) => Boolean(c.name) && !TEXTS.includes(c.type) && c.type !== 'Footer'
/** How an answer travels from one page to the next */
const dataType = (c: VisualComponent) =>
  c.type === 'CheckboxGroup' ? { type: 'array', items: { type: 'string' }, __example__: ['a'] } : c.type === 'OptIn' ? { type: 'boolean', __example__: true } : { type: 'string', __example__: 'a' }

/** Pages in the order the customer sees them: each one leads to a single next one. */
export function inOrder(screens: VisualScreen[]): VisualScreen[] {
  const seen: VisualScreen[] = []
  let next: VisualScreen | undefined = screens[0]
  while (next && !seen.includes(next)) {
    seen.push(next)
    const go: VisualScreen['successAction'] = next.successAction
    next = go?.type === 'navigate' ? screens.find((s) => s.id === go.nextScreenId) : undefined
  }
  return seen
}

/** The editor's pages, in the format Meta expects. */
function serialize(screens: VisualScreen[], version: FlowVersion = '6.0'): Record<string, any> {
  const pages = inOrder(screens)
  // Letters and underscores only, and never twice the same
  const ids = pages.map((_, i) => `SCREEN_${String.fromCharCode(65 + (i % 26))}${i >= 26 ? String.fromCharCode(65 + Math.floor(i / 26) - 1) : ''}`)
  const before: VisualComponent[] = []
  const files: [string, string][] = []

  const metaScreens = pages.map((page, i) => {
    const last = i === pages.length - 1
    const own = page.components.filter(isQuestion)
    // Everything already answered goes along: the last page sends it all
    const payload = Object.fromEntries([
      ...before.map((c) => [c.name!, `\${data.${c.name}}`]),
      ...own.filter((c) => last || !isPicker(c)).map((c) => [c.name!, `\${form.${c.name}}`]),
      ...(last ? files : []),
    ])
    const action = last ? { name: 'complete', payload } : { name: 'navigate', next: { type: 'screen', name: ids[i + 1] }, payload }
    const footer = page.components.find((c) => c.type === 'Footer')
    const screen = {
      id: ids[i],
      title: page.title || 'Formulaire',
      ...(before.length && { data: Object.fromEntries(before.map((c) => [c.name!, dataType(c)])) }),
      ...(last && { terminal: true }),
      layout: {
        type: 'SingleColumnLayout',
        children: [
          {
            type: 'Form',
            name: `form_${ids[i].toLowerCase()}`,
            children: [
              ...page.components.filter((c) => c.type !== 'Footer').flatMap(component),
              { type: 'Footer', label: (footer?.label || (last ? 'Envoyer' : 'Continuer')).slice(0, 35), 'on-click-action': action },
            ],
          },
        ],
      },
    }
    before.push(...own.filter((c) => !isPicker(c)))
    files.push(...own.filter(isPicker).map((c): [string, string] => [c.name!, `\${screen.${ids[i]}.form.${c.name}}`]))
    return screen
  })

  return {
    version,
    routing_model: Object.fromEntries(ids.map((id, i) => [id, ids[i + 1] ? [ids[i + 1]] : []])),
    screens: metaScreens,
    // What the editor reopens. Never sent to Meta.
    _whatooz_visual_state: screens,
  }
}

/** How many files a question takes */
export const filesOf = (c: { max_files?: number }) => Math.min(10, Math.max(1, c.max_files ?? 1))

function component(c: VisualComponent): Record<string, any>[] {
  const label = (c.label ?? '').trim()
  if (TEXTS.includes(c.type)) return label ? [{ type: c.type, text: label }] : []
  if (isPicker(c)) {
    const what = c.type === 'PhotoPicker' ? 'photos' : 'documents'
    const note = c.helper_text?.trim()
    return [{ type: c.type, name: c.name, label: label.slice(0, 80), ...(note && { description: note.slice(0, 300) }), [`min-uploaded-${what}`]: c.required ? 1 : 0, [`max-uploaded-${what}`]: filesOf(c), 'max-file-size-kb': 10240 }]
  }
  const type = c.type === 'RadioButtons' ? 'RadioButtonsGroup' : c.type
  // A question longer than Meta allows is written above its field
  const long = label.length > (LABEL_LIMIT[c.type] ?? Infinity)
  const field: Record<string, any> = { type, name: c.name, label: long ? (SHORT_NAME[c.type] ?? 'Votre réponse') : label, required: c.required ?? false }
  if (CHOICES.includes(c.type)) field['data-source'] = c.options?.length ? c.options.map(({ id, title }) => ({ id, title })) : [{ id: 'option', title: 'Option' }]
  if (c.type === 'TextInput' && c.input_type && c.input_type !== 'text') field['input-type'] = c.input_type
  const help = c.helper_text?.trim()
  if (help && ['TextInput', 'TextArea', 'DatePicker'].includes(c.type)) field['helper-text'] = help.slice(0, 80)
  // Kept as they are for forms made elsewhere
  for (const key of ['min-date', 'max-date', 'description', 'src', 'height', 'scale-type']) if (c[key] !== undefined) field[key] = c[key]
  return long ? [{ type: 'TextSubheading', text: label }, field] : [field]
}

/** Reopens a form in the editor, even one made in Meta's own tool. */
function deserialize(flowJson: any): VisualScreen[] {
  if (flowJson?._whatooz_visual_state) return flowJson._whatooz_visual_state
  if (!Array.isArray(flowJson?.screens)) return []
  const goesTo = (children: any[] = []): string | undefined => {
    for (const c of children) {
      const to = c['on-click-action']?.next?.name ?? goesTo(c.children)
      if (to) return to
    }
  }
  return flowJson.screens.map((s: any, i: number): VisualScreen => {
    const components: VisualComponent[] = []
    const visit = (children: any[] = []) =>
      children.forEach((c, j) => {
        if (c.type === 'Form') return visit(c.children)
        const { 'data-source': options, 'helper-text': help, 'input-type': input, 'on-click-action': _action, ...rest } = c
        components.push({
          ...rest,
          id: `c_${i}_${components.length}_${j}`,
          type: c.type === 'RadioButtonsGroup' ? 'RadioButtons' : c.type,
          label: c.label ?? c.text,
          ...(Array.isArray(options) && { options }),
          ...(help && { helper_text: help }),
          ...(input && { input_type: input }),
          ...(isPicker(c) && {
            required: Number(c['min-uploaded-photos'] ?? c['min-uploaded-documents'] ?? 0) > 0,
            max_files: Math.min(10, Number(c['max-uploaded-photos'] ?? c['max-uploaded-documents'] ?? 10)),
            ...(c.description && { helper_text: c.description }),
          }),
        })
      })
    visit(s.layout?.children)
    const next = goesTo(s.layout?.children)
    return { id: s.id, title: s.title || s.id, terminal: Boolean(s.terminal), components, ...(next && { successAction: { type: 'navigate', nextScreenId: next } }) }
  })
}

export const FlowJsonSerializer = { serialize, deserialize }
