import type { IconName } from '@/components/icons/solar'
import type { VisualComponent, VisualScreen } from '@/lib/whatsapp/flows/validator'

/** What a form can hold, in plain words. */
export interface Kind {
  key: string
  type: VisualComponent['type']
  input?: string
  label: string
  icon: IconName
  placeholder: string
}

export const KINDS: Kind[] = [
  { key: 'short', type: 'TextInput', label: 'Texte court', icon: 'text', placeholder: 'Votre nom' },
  { key: 'long', type: 'TextArea', label: 'Texte long', icon: 'note', placeholder: 'De quoi avez-vous besoin ?' },
  { key: 'one', type: 'RadioButtons', label: 'Un choix', icon: 'target', placeholder: 'Que préférez-vous ?' },
  { key: 'many', type: 'CheckboxGroup', label: 'Plusieurs choix', icon: 'checkbox', placeholder: 'Qu’est-ce qui vous intéresse ?' },
  { key: 'list', type: 'Dropdown', label: 'Liste', icon: 'dropdown', placeholder: 'Quelle ville ?' },
  { key: 'date', type: 'DatePicker', label: 'Date', icon: 'date', placeholder: 'Quel jour vous convient ?' },
  { key: 'number', type: 'TextInput', input: 'number', label: 'Nombre', icon: 'keyboard', placeholder: 'Combien ?' },
  { key: 'phone', type: 'TextInput', input: 'phone', label: 'Téléphone', icon: 'phone', placeholder: 'Votre numéro' },
  { key: 'email', type: 'TextInput', input: 'email', label: 'E-mail', icon: 'letter', placeholder: 'Votre e-mail' },
  { key: 'photo', type: 'PhotoPicker', label: 'Photo', icon: 'camera', placeholder: 'Envoyez une photo du modèle' },
  { key: 'document', type: 'DocumentPicker', label: 'Document', icon: 'file', placeholder: 'Joignez votre justificatif' },
  { key: 'agree', type: 'OptIn', label: 'Accord', icon: 'agreement', placeholder: 'J’accepte de recevoir vos nouvelles' },
  { key: 'title', type: 'TextHeading', label: 'Titre', icon: 'title', placeholder: 'Un titre' },
  { key: 'text', type: 'TextBody', label: 'Texte', icon: 'text', placeholder: 'Une explication' },
]
export const kindOf = (c: VisualComponent) =>
  KINDS.find((k) => k.type === c.type && (k.input ?? 'text') === (c.type === 'TextInput' ? (c.input_type ?? 'text') : 'text')) ??
  KINDS.find((k) => k.type === (c.type === 'RadioButtonsGroup' ? 'RadioButtons' : c.type === 'TextSubheading' ? 'TextHeading' : c.type === 'TextCaption' ? 'TextBody' : c.type))
export const isText = (c: VisualComponent) => ['TextHeading', 'TextSubheading', 'TextBody', 'TextCaption'].includes(c.type)
export const hasChoices = (c: VisualComponent) => ['RadioButtons', 'RadioButtonsGroup', 'CheckboxGroup', 'Dropdown'].includes(c.type)

const uid = () => crypto.randomUUID().slice(0, 8)
export const newQuestion = (k: Kind): VisualComponent => ({
  id: `c_${uid()}`,
  type: k.type,
  label: '',
  ...(k.input && { input_type: k.input }),
  ...(!['TextHeading', 'TextBody'].includes(k.type) && { name: `question_${uid()}`, unnamed: true, required: k.type !== 'OptIn' }),
  ...(['RadioButtons', 'CheckboxGroup', 'Dropdown'].includes(k.type) && { options: [{ id: '', title: '' }, { id: '', title: '' }] }),
})
export const newPage = (): VisualScreen => ({ id: `PAGE_${uid()}`, title: '', components: [{ id: `c_${uid()}`, type: 'Footer', label: '' }] })
export const footerOf = (s: VisualScreen) => s.components.find((c) => c.type === 'Footer')
export const bodyOf = (s: VisualScreen) => s.components.filter((c) => c.type !== 'Footer')

/** Each page leads to the next; the last one sends. */
export const chain = (screens: VisualScreen[]): VisualScreen[] =>
  screens.map((s, i) => ({ ...s, terminal: i === screens.length - 1, successAction: screens[i + 1] ? { type: 'navigate', nextScreenId: screens[i + 1].id } : undefined }))
