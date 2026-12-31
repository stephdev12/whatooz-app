import type { TemplateButton, TemplateDefinition } from './types'

export interface ValidationResult {
  valid: boolean
  errors: { message: string; path: string }[]
}
const VARIABLE = /\{\{\s*([\w-]+)\s*\}\}/g

/** What Meta would refuse, said before sending. */
export function validateTemplate(t: TemplateDefinition): ValidationResult {
  const errors: ValidationResult['errors'] = []
  const fail = (path: string, message: string) => void errors.push({ path, message })

  if (!/^[a-z0-9_]{1,512}$/.test(t.name ?? '')) fail('name', 'Donnez un nom au modèle.')
  if (!t.category) fail('category', 'Choisissez à quoi sert ce modèle.')
  if (!t.language) fail('language', 'Choisissez la langue du message.')

  const text = t.body?.text?.trim() ?? ''
  const used = [...text.matchAll(VARIABLE)].map((m) => m[1])
  if (!text) fail('body', 'Écrivez le message.')
  else {
    if (text.length > 1024) fail('body', 'Le message dépasse 1 024 caractères.')
    if (/^\{\{/.test(text) || /\}\}$/.test(text)) fail('body', 'Le message ne peut pas commencer ni finir par une information. Ajoutez un mot ou un point.')
    if (/\}\}\s*\{\{/.test(text)) fail('body', 'Séparez les informations par au moins un mot.')
    if (/\n{3,}/.test(text)) fail('body', 'Laissez au plus une ligne vide entre deux paragraphes.')
    for (const name of new Set(used)) {
      const v = t.body.variables?.find((x) => String(x.position) === name || x.name === name)
      if (!v?.example?.trim()) fail('variables', `Donnez un exemple pour « ${v?.label ?? `information ${name}`} » : Meta le demande.`)
    }
  }

  const checkButtons = (buttons: TemplateButton[], path: string, limit: number) => {
    const count = (type: string) => buttons.filter((b) => b.type === type).length
    if (buttons.length > limit) fail(path, `${limit} boutons au maximum.`)
    if (count('URL') > 2) fail(path, 'Deux liens au maximum.')
    for (const type of ['PHONE_NUMBER', 'COPY_CODE', 'FLOW']) if (count(type) > 1) fail(path, 'Un seul bouton de ce type est accepté.')
    buttons.forEach((b, i) => {
      const at = `${path}.${i}`
      if (b.type !== 'COPY_CODE' && !b.text?.trim()) fail(at, 'Écrivez le texte du bouton.')
      if ((b.text?.length ?? 0) > 40) fail(at, 'Le texte d’un bouton est limité à 40 caractères.')
      if (b.type === 'URL' && !/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(b.url ?? '')) fail(at, 'Ajoutez l’adresse du lien, avec https://')
      if (b.type === 'PHONE_NUMBER' && !/^\+?\d{8,15}$/.test((b.phoneNumber ?? '').replace(/[\s.-]/g, ''))) fail(at, 'Ajoutez un numéro avec l’indicatif du pays.')
      if (b.type === 'COPY_CODE' && !b.example?.trim()) fail(at, 'Donnez un exemple de code.')
      if (b.type === 'COPY_CODE' && (b.example?.length ?? 0) > 20) fail(at, 'Le code est limité à 20 caractères.')
      if (b.type === 'FLOW' && !b.flow?.flowId) fail(at, 'Choisissez un formulaire publié.')
    })
  }

  const cards = t.carousel?.cards
  if (t.carousel?.type === 'PRODUCT') {
    const products = t.carousel.products ?? []
    if (products.length < 2) fail('products', 'Choisissez au moins deux produits.')
    if (products.length > 10) fail('products', 'Dix produits au maximum.')
    if (new Set(products.map((p) => p.catalogId)).size > 1) fail('products', 'Les produits doivent venir du même catalogue.')
    if (t.category !== 'MARKETING') fail('category', 'Meta accepte les produits à défiler seulement dans une promotion.')
  } else if (cards?.length) {
    if (cards.length < 2) fail('cards', 'Un carrousel demande au moins deux cartes.')
    if (cards.length > 10) fail('cards', 'Dix cartes au maximum.')
    cards.forEach((c, i) => {
      if (!c.media.mediaUrl && !c.media.mediaHandle) fail(`cards.${i}`, `Ajoutez l’image de la carte ${i + 1}.`)
      if ((c.body?.length ?? 0) > 160) fail(`cards.${i}`, 'Le texte d’une carte est limité à 160 caractères.')
      if (Boolean(c.body?.trim()) !== Boolean(cards[0].body?.trim())) fail(`cards.${i}`, 'Toutes les cartes ont un texte, ou aucune.')
      checkButtons(c.buttons, `cards.${i}`, 2)
    })
  } else {
    const h = t.header
    if (h?.type === 'TEXT' && !h.text.trim()) fail('header', 'Écrivez le titre ou retirez-le.')
    if (h?.type === 'TEXT' && h.text.length > 60) fail('header', 'Le titre est limité à 60 caractères.')
    if (h && (h.type === 'IMAGE' || h.type === 'VIDEO' || h.type === 'DOCUMENT') && !h.mediaUrl && !h.mediaHandle) fail('header', 'Ajoutez le fichier ou retirez-le.')
    if ((t.footer?.text?.length ?? 0) > 60) fail('footer', 'Le bas de message est limité à 60 caractères.')
    checkButtons(t.buttons ?? [], 'buttons', 10)
  }
  return { valid: !errors.length, errors }
}
