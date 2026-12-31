import { FlowJsonSerializer } from './parser'
import type { ComponentType } from './registry'
import { FlowValidator, type VisualScreen } from './validator'

/** The short form used to describe a form: a title and its questions. */
export interface SimpleScreen {
  title: string
  button?: string
  fields: {
    type: 'titre' | 'texte' | 'champ' | 'paragraphe' | 'choix_unique' | 'choix_multiple' | 'liste' | 'date' | 'photo' | 'document' | 'accord'
    label: string
    name?: string
    required?: boolean
    help?: string
    options?: string[]
  }[]
}

const FIELD_TYPES: Record<SimpleScreen['fields'][number]['type'], ComponentType> = {
  titre: 'TextHeading',
  texte: 'TextBody',
  champ: 'TextInput',
  paragraphe: 'TextArea',
  choix_unique: 'RadioButtons',
  choix_multiple: 'CheckboxGroup',
  liste: 'Dropdown',
  date: 'DatePicker',
  photo: 'PhotoPicker',
  document: 'DocumentPicker',
  accord: 'OptIn',
}

export const slug = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40)

/** The answer is what the customer reads: the option's own words are its id. */
export const optionsOf = (titles: string[]) => [...new Set(titles.map((t) => t.trim().slice(0, 30)))].filter(Boolean).map((title) => ({ id: title, title }))

/** Turns the short form into the editor's screens, chained one after the other. */
export function screensFromSimple(screens: SimpleScreen[]): VisualScreen[] {
  const names = new Set<string>()
  const ids = screens.map((_, i) => `SCREEN_${String.fromCharCode(65 + i)}`)
  return screens.map((screen, i) => ({
    id: ids[i],
    title: screen.title.slice(0, 30),
    terminal: i === screens.length - 1,
    successAction: i < screens.length - 1 ? { type: 'navigate' as const, nextScreenId: ids[i + 1] } : undefined,
    components: [
      ...screen.fields.map((f, j) => {
        const isText = f.type === 'titre' || f.type === 'texte'
        const base = slug(f.name || f.label) || `champ_${j + 1}`
        let name = isText ? undefined : base
        for (let n = 2; name && names.has(name); n++) name = `${base}_${n}`
        if (name) names.add(name)
        return {
          id: `c_${i}_${j}`,
          type: FIELD_TYPES[f.type],
          label: f.label,
          ...(name && { name, required: f.required ?? true }),
          ...(f.help && { helper_text: f.help }),
          ...(f.options && { options: optionsOf(f.options) }),
        }
      }),
      { id: `c_${i}_footer`, type: 'Footer' as const, label: screen.button || (i === screens.length - 1 ? 'Envoyer' : 'Continuer') },
    ],
  }))
}

export function flowJsonFromScreens(screens: VisualScreen[]) {
  const check = FlowValidator.validate(screens, '6.0')
  if (!check.isValid) throw new Error(check.errors.join(' '))
  return FlowJsonSerializer.serialize(screens, '6.0')
}
