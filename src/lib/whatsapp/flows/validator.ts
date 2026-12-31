import { filesOf, isPicker } from './parser'
import { isComponentSupported, type ComponentType, type FlowVersion } from './registry'

/** One page of a form, as edited. */
export interface VisualScreen {
  id: string
  title: string
  terminal?: boolean
  components: VisualComponent[]
  successAction?: { type: 'navigate'; nextScreenId: string }
}

export interface VisualComponent {
  id: string
  type: ComponentType
  label?: string
  /** Key of the answer */
  name?: string
  required?: boolean
  helper_text?: string
  /** Photo and Document: how many can be sent */
  max_files?: number
  options?: { id: string; title: string; description?: string }[]
  // Other properties of Meta's format are carried along
  [key: string]: any
}

const QUESTIONS = ['TextInput', 'TextArea', 'Dropdown', 'RadioButtons', 'RadioButtonsGroup', 'CheckboxGroup', 'DatePicker', 'OptIn', 'PhotoPicker', 'DocumentPicker']
const CHOICES = ['Dropdown', 'RadioButtons', 'RadioButtonsGroup', 'CheckboxGroup']

/** What stops a form from being published, in plain words. */
function validate(screens: VisualScreen[], version: FlowVersion): { isValid: boolean; errors: string[]; screenId?: string; componentId?: string } {
  const errors: string[] = []
  let at: { screenId?: string; componentId?: string } = {}
  const fail = (text: string, screenId?: string, componentId?: string) => {
    if (!errors.length) at = { screenId, componentId }
    errors.push(text)
  }
  if (!screens?.length) fail('Ajoutez au moins une question.')
  const names = new Set<string>()
  screens?.forEach((s, i) => {
    const where = screens.length > 1 ? ` (page ${i + 1})` : ''
    if (!s.components.some((c) => c.type !== 'Footer')) fail(`Ajoutez une question${where}.`, s.id)
    const pickers = s.components.filter(isPicker)
    if (pickers.length > 1) fail(`WhatsApp accepte une seule question avec fichiers par page${where}. Mettez « ${pickers[1].label || 'la seconde'} » sur une autre page.`, s.id, pickers[1].id)
    for (const c of s.components) {
      if (!isComponentSupported(c.type, version)) fail(`« ${c.label || c.type} » n’est pas pris en charge par WhatsApp${where}.`, s.id, c.id)
      if (c.type !== 'Footer' && c.type !== 'Image' && !c.label?.trim()) fail(`Écrivez la question${where}.`, s.id, c.id)
      if (QUESTIONS.includes(c.type)) {
        if (!c.name || names.has(c.name)) fail(`Deux questions portent le même nom : « ${c.label} ».`, s.id, c.id)
        names.add(c.name ?? '')
      }
      if (CHOICES.includes(c.type) && !(c.options?.length && c.options.every((o) => o.title.trim()))) fail(`Écrivez les choix de « ${c.label || 'cette question'} ».`, s.id, c.id)
    }
  })
  if ((screens ?? []).flatMap((s) => s.components).filter(isPicker).reduce((n, c) => n + filesOf(c), 0) > 10) fail('Dix fichiers au plus par formulaire.')
  if (screens?.length && !names.size) fail('Ajoutez au moins une question.', screens[0].id)
  return { isValid: !errors.length, errors, ...at }
}

export const FlowValidator = { validate }
