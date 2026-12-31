import type { IconName } from '@/components/icons/solar'
import type { Tone } from '@/components/ui/icon'
import type { BuilderEdge, BuilderNode, BuilderNodeType } from '@/components/automations/builder/types'

/**
 * Every step an automation can hold: how it looks, what it needs, what it says once set.
 * Shared by the builder, the list and the server (an incomplete automation cannot be activated).
 */
export type Group = 'when' | 'send' | 'decide' | 'sell' | 'organize' | 'connect'
export const GROUPS: { id: Group; label: string }[] = [
  { id: 'send', label: 'Écrire' },
  { id: 'decide', label: 'Décider' },
  { id: 'sell', label: 'Vendre' },
  { id: 'organize', label: 'Organiser' },
  { id: 'connect', label: 'Relier' },
]

type Data = Record<string, any>
export interface Block {
  key: string
  type: BuilderNodeType
  sub?: string
  label: string
  hint: string
  icon: IconName
  tone: Tone
  group: Group
  words?: string
  make: () => Data
  /** One line under the step */
  summary?: (d: Data) => string
  /** What is still missing, or nothing */
  missing?: (d: Data) => string | false | undefined
  /** Exits, when there are two */
  exits?: (d: Data) => [id: string, label: string][] | null
}

const payload = (d: Data): Data => d.actionPayload ?? {}
const quote = (text?: string) => (text ? readTokens(text).replace(/\s+/g, ' ').trim() : '')

export const TOKENS: Record<string, string> = {
  'contact.first_name': 'Prénom',
  'contact.name': 'Nom',
  'contact.phone': 'Téléphone',
  'message.text': 'Message reçu',
  'order.total': 'Montant',
  amount: 'Montant',
  payment_url: 'Lien de paiement',
  date: 'Date du jour',
  sheet_found: 'Ligne trouvée',
  time: 'Heure',
}
export const tokenLabel = (path: string) => {
  const key = path.trim()
  if (TOKENS[key]) return TOKENS[key]
  const words = key.split('.').pop()!.replace(/[_-]+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}
/** "Bonjour {{ contact.first_name }}" → "Bonjour Prénom" */
export const readTokens = (text: string) => text.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_, path) => tokenLabel(path))

export function duration(minutes: unknown) {
  const m = Number(minutes) || 0
  if (m >= 1440 && m % 1440 === 0) return `${m / 1440} ${m >= 2880 ? 'jours' : 'jour'}`
  if (m >= 60 && m % 60 === 0) return `${m / 60} h`
  return `${m} min`
}

const action = (sub: string, actionPayload: Data, more: Data = {}) => ({ actionType: sub, actionPayload, ...more })
const trigger = (sub: string, label: string, hint: string, icon: IconName, tone: Tone, summary?: Block['summary']): Block => ({
  key: `when:${sub}`, type: 'triggerNode', sub, label, hint, icon, tone, group: 'when', summary, make: () => ({ triggerType: sub, triggerValue: '' }),
})

const OPERATORS: Record<string, string> = {
  contains: 'contient',
  not_contains: 'ne contient pas',
  equals: 'est',
  not_equals: 'n’est pas',
  starts_with: 'commence par',
  ends_with: 'finit par',
  greater_than: 'est supérieur à',
  less_than: 'est inférieur à',
  not_empty: 'est rempli',
  empty: 'est vide',
}
export const CONDITION_OPERATORS = Object.entries(OPERATORS)
export const needsValue = (operator: string) => !['empty', 'not_empty', 'exists'].includes(operator)

const productIds = (d: Data): string[] => {
  const p = payload(d)
  const many = Array.isArray(p.productRetailerIds) ? p.productRetailerIds : String(p.productRetailerIds ?? '').split(',')
  return [...many, p.productRetailerId].map((s) => String(s ?? '').trim()).filter(Boolean)
}
export { productIds }

export interface Choice {
  id: string
  label: string
}
export const choicesOf = (d: Data): Choice[] => (Array.isArray(payload(d).choices) ? payload(d).choices : [])
export const newChoice = (label = ''): Choice => ({ id: `c_${Math.random().toString(36).slice(2, 10)}`, label })

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
/** Where a reply leads after a question with choices: tapped (its id), typed by name, or by its number. */
export function replyPath(node: { id: string; data: Data }, edges: { source: string; target: string; sourceHandle?: string | null }[], text: string, tappedId?: string) {
  const said = plain(text)
  const choices = choicesOf(node.data)
  const choice = choices.find((c) => c.id === tappedId) ?? choices.find((c, i) => c.label.trim() === text.trim() || (said && (said === plain(c.label) || said === String(i + 1))))
  return { known: Boolean(choice), next: edges.filter((e) => e.source === node.id && e.sourceHandle === (choice?.id ?? 'other')).map((e) => e.target) }
}

const waits: Block['exits'] = () => [['next', 'Réponse'], ['timeout', 'Sans réponse']]

export const BLOCKS: Block[] = [
  trigger('keyword', 'Un message arrive', 'Avec certains mots, ou n’importe lequel', 'chat', 'blue', (d) => (d.triggerValue?.trim() ? d.triggerValue.split(',').map((w: string) => w.trim()).filter(Boolean).join(', ') : 'N’importe quel message')),
  trigger('first_message', 'Un nouveau client écrit', 'Son tout premier message', 'userPlus', 'green'),
  trigger('flow_completed', 'Un formulaire est rempli', 'Au choix, ou n’importe lequel', 'form', 'teal'),
  trigger('order_created', 'Une commande arrive', 'Panier envoyé depuis le catalogue', 'cart', 'orange'),
  trigger('payment_confirmed', 'Un paiement est reçu', 'L’argent est arrivé', 'money', 'green'),
  trigger('payment_failed', 'Un paiement échoue', 'Refusé ou abandonné', 'receipt', 'rose'),

  {
    key: 'send:message', type: 'actionNode', sub: 'send_message', label: 'Message', hint: 'Un texte, avec le nom du client', icon: 'chat', tone: 'blue', group: 'send', words: 'texte repondre',
    make: () => action('send_message', { text: '' }),
    summary: (d) => quote(payload(d).text ?? d.text),
    missing: (d) => !(payload(d).text ?? d.text)?.trim() && 'Écrivez le message',
  },
  {
    key: 'send:choices', type: 'actionNode', sub: 'send_choices', label: 'Question à choix', hint: 'Des boutons, un chemin pour chacun', icon: 'list', tone: 'amber', group: 'send', words: 'bouton menu liste reponse',
    make: () => action('send_choices', { text: '', choices: [newChoice(), newChoice()] }, { timeoutMinutes: 1440, saveAs: 'choix' }),
    summary: (d) => quote(payload(d).text),
    missing: (d) => {
      const labels = choicesOf(d).map((c) => plain(c.label) || c.label.trim())
      if (!payload(d).text?.trim()) return 'Écrivez la question'
      if (!labels.length || labels.some((l) => !l)) return 'Écrivez chaque choix'
      return new Set(labels).size < labels.length && 'Deux choix sont identiques'
    },
    exits: (d) => [...choicesOf(d).map((c, i): [string, string] => [c.id, c.label.trim() || `Choix ${i + 1}`]), ['other', 'Autre réponse'], ['timeout', 'Sans réponse']],
  },
  {
    key: 'send:template', type: 'actionNode', sub: 'send_template', label: 'Modèle', hint: 'Un modèle approuvé, même après 24 h', icon: 'template', tone: 'violet', group: 'send', words: 'template relance',
    make: () => action('send_template', { templateName: '', filling: {} }),
    summary: (d) => (payload(d).templateName || payload(d).template_name || d.templateName || d.templateId || '').replace(/_/g, ' '),
    missing: (d) => !(payload(d).templateName || payload(d).template_name || d.templateName || d.templateId) && 'Choisissez un modèle',
  },
  {
    key: 'send:form', type: 'actionNode', sub: 'send_flow', label: 'Formulaire', hint: 'Des questions dans WhatsApp', icon: 'form', tone: 'teal', group: 'send', words: 'flow rendez-vous',
    make: () => action('send_flow', {}, { flowId: '', buttonText: 'Ouvrir', ctaMessage: '', waitForResponse: true, timeoutMinutes: 1440 }),
    summary: (d) => d.flowName || quote(d.ctaMessage),
    missing: (d) => !(d.flowId || payload(d).flowId || payload(d).flow_id) && 'Choisissez un formulaire',
    exits: (d) => (d.waitForResponse === false ? null : waits!(d)),
  },
  {
    key: 'send:assistant', type: 'actionNode', sub: 'ai_agent', label: 'Assistant', hint: 'L’IA rédige la réponse', icon: 'assistant', tone: 'violet', group: 'send', words: 'ia intelligence gpt',
    make: () => action('ai_agent', { prompt: '' }),
    summary: (d) => quote(payload(d).prompt || payload(d).agentPrompt) || 'Répond au dernier message',
  },

  {
    key: 'decide:if', type: 'conditionNode', label: 'Si', hint: 'Deux chemins selon le cas', icon: 'branch', tone: 'amber', group: 'decide', words: 'condition sinon',
    make: () => ({ conditionField: 'message.text', conditionType: 'contains', conditionValue: '' }),
    summary: (d) => `${tokenLabel(d.conditionField === 'tag' ? 'étiquette' : d.conditionField || 'message.text')} ${OPERATORS[d.conditionType] ?? 'est'}${needsValue(d.conditionType) && d.conditionValue ? ` ${quote(String(d.conditionValue))}` : ''}`,
    missing: (d) => needsValue(d.conditionType) && !String(d.conditionValue ?? '').trim() && 'Indiquez la valeur attendue',
    exits: () => [['true', 'Oui'], ['false', 'Non']],
  },
  {
    key: 'decide:reply', type: 'waitNode', sub: 'reply', label: 'Attendre la réponse', hint: 'Jusqu’au prochain message du client', icon: 'reply', tone: 'sky', group: 'decide', words: 'question',
    make: () => ({ waitFor: 'reply', timeoutMinutes: 1440, saveAs: 'reponse' }),
    summary: (d) => `${duration(d.timeoutMinutes || 1440)} au plus`,
    exits: waits,
  },
  {
    key: 'decide:delay', type: 'delayNode', label: 'Patienter', hint: 'Minutes, heures ou jours', icon: 'hourglass', tone: 'sky', group: 'decide', words: 'delai pause',
    make: () => ({ delayMinutes: 60 }),
    summary: (d) => duration(d.delayMinutes),
    missing: (d) => !(Number(d.delayMinutes) > 0) && 'Indiquez une durée',
  },

  {
    key: 'sell:payment', type: 'actionNode', sub: 'create_saspay_payment', label: 'Lien de paiement', hint: 'Mobile Money ou carte', icon: 'card', tone: 'green', group: 'sell', words: 'argent saspay orange mtn wave',
    make: () => action('create_saspay_payment', { paymentAmount: '{{ order.total }}', paymentMessage: 'Voici votre lien de paiement :' }),
    summary: (d) => amountText(paymentAmount(d)),
    missing: (d) => !String(paymentAmount(d)).trim() && 'Indiquez le montant',
  },
  {
    key: 'sell:products', type: 'actionNode', sub: 'send_product_list', label: 'Produits', hint: 'Un ou plusieurs articles', icon: 'product', tone: 'orange', group: 'sell', words: 'article catalogue liste',
    make: () => action('send_product_list', { text: '', productRetailerIds: [], layout: 'carousel' }),
    summary: (d) => (productIds(d).length ? `${productIds(d).length} article${productIds(d).length > 1 ? 's' : ''}` : ''),
    missing: (d) => !productIds(d).length && 'Choisissez un article',
  },
  {
    key: 'sell:catalog', type: 'actionNode', sub: 'send_catalog', label: 'Catalogue', hint: 'Un bouton vers toute la boutique', icon: 'catalog', tone: 'orange', group: 'sell',
    make: () => action('send_catalog', { message: 'Voici notre catalogue.' }),
    summary: (d) => quote(payload(d).message || d.catalogMessage),
  },

  {
    key: 'organize:tag', type: 'actionNode', sub: 'add_tag', label: 'Étiqueter', hint: 'Classer le client', icon: 'tag', tone: 'rose', group: 'organize',
    make: () => action('add_tag', { tagName: '' }),
    summary: (d) => payload(d).tagName || d.tagName || '',
    missing: (d) => !(payload(d).tagName || d.tagName)?.trim() && 'Choisissez une étiquette',
  },
  {
    key: 'organize:untag', type: 'actionNode', sub: 'remove_tag', label: 'Retirer l’étiquette', hint: 'Ne plus classer le client', icon: 'tag', tone: 'gray', group: 'organize',
    make: () => action('remove_tag', { tagName: '' }),
    summary: (d) => payload(d).tagName || d.tagName || '',
    missing: (d) => !(payload(d).tagName || d.tagName)?.trim() && 'Choisissez une étiquette',
  },
  {
    key: 'organize:assign', type: 'actionNode', sub: 'assign_agent', label: 'Confier la conversation', hint: 'À une personne ou à l’assistant', icon: 'userCheck', tone: 'sky', group: 'organize', words: 'conseiller agent humain équipe assistant ia',
    make: () => action('assign_agent', { assignedUserId: '' }),
    summary: (d) => d.assigneeName || '',
    missing: (d) => !(payload(d).assignedUserId || payload(d).agentId || d.assignedUserId) && 'Choisissez une personne',
  },

  {
    key: 'connect:sheets', type: 'actionNode', sub: 'google_sheets', label: 'Google Sheets', hint: 'Ajouter ou chercher une ligne', icon: 'widget', tone: 'green', group: 'connect', words: 'tableur excel',
    make: () => action('google_sheets', { sheetsOperation: 'append_row', sheetsConnectionId: '', sheetsSpreadsheetId: '', sheetsSheetName: '', sheetsColumns: [], sheetsAutoMapFlow: true }),
    summary: (d) => payload(d).sheetsSpreadsheetTitle || payload(d).sheetsSheetName || '',
    missing: (d) => !payload(d).sheetsWebhookUrl && !payload(d).sheetsSpreadsheetId && 'Choisissez une feuille',
  },
  {
    key: 'connect:calendar', type: 'actionNode', sub: 'google_calendar', label: 'Google Agenda', hint: 'Créer un rendez-vous', icon: 'calendar', tone: 'blue', group: 'connect', words: 'calendar rendez-vous',
    make: () => action('google_calendar', { calendarOperation: 'create_event', calendarId: 'primary', calendarConnectionId: '', calendarSummary: 'Rendez-vous avec {{ contact.name }}', calendarDescription: '{{ contact.phone }}', calendarStartTime: '', calendarMinutes: 60 }),
    summary: (d) => quote(payload(d).calendarSummary),
    missing: (d) => (!payload(d).calendarConnectionId && !payload(d).calendarAuthToken ? 'Connectez Google' : !payload(d).calendarStartTime?.trim() && 'Indiquez la date'),
  },
  {
    key: 'connect:notion', type: 'actionNode', sub: 'notion', label: 'Notion', hint: 'Ajouter une fiche', icon: 'note', tone: 'gray', group: 'connect',
    make: () => action('notion', { notionOperation: 'create_page', notionApiKey: '', notionDatabaseId: '', notionPageTitle: '{{ contact.name }}', notionColumns: [] }),
    summary: (d) => quote(payload(d).notionPageTitle),
    missing: (d) => (!payload(d).notionApiKey ? 'Ajoutez la clé Notion' : !payload(d).notionDatabaseId && !payload(d).notionPageId && 'Indiquez la base'),
  },
  {
    key: 'connect:telegram', type: 'actionNode', sub: 'telegram_message', label: 'Telegram', hint: 'Prévenir votre équipe', icon: 'send', tone: 'sky', group: 'connect', words: 'alerte notification',
    make: () => action('telegram_message', { telegramOperation: 'send_message', telegramBotToken: '', telegramChatId: '', telegramText: 'Nouveau message de {{ contact.name }} : {{ message.text }}', telegramParseMode: 'None' }),
    summary: (d) => quote(payload(d).telegramText || payload(d).telegramCaption),
    missing: (d) => (!payload(d).telegramBotToken ? 'Ajoutez la clé du bot' : !payload(d).telegramChatId && 'Indiquez la discussion'),
  },
  {
    key: 'connect:http', type: 'actionNode', sub: 'http_request', label: 'Appel HTTP', hint: 'N’importe quel autre outil', icon: 'globe', tone: 'gray', group: 'connect', words: 'api webhook url zapier make n8n',
    make: () => action('http_request', { method: 'POST', url: '', authType: 'none', contentType: 'json', body: '', queryParams: [], headersList: [] }),
    summary: (d) => (payload(d).url ?? '').replace(/^https?:\/\//, ''),
    missing: (d) => !/^https?:\/\/.+/.test((payload(d).url ?? '').trim()) && 'Indiquez l’adresse',
  },
]

// Older automations hold steps that now share a block
const ALIASES: Record<string, string> = { send_product: 'send_product_list', send_product_carousel: 'send_product_list' }

export const paymentAmount = (d: Data) => payload(d).amount || payload(d).paymentAmount || d.paymentAmount || ''
const amountText = (raw: unknown) => {
  const text = String(raw ?? '').trim()
  if (/order\.total|\bamount\b/.test(text)) return 'Montant de la commande'
  return /^\d+$/.test(text) ? `${Number(text).toLocaleString('fr-FR')} FCFA` : readTokens(text)
}

export function blockOf(node: { type?: string; data: Data }): Block | undefined {
  const d = node.data
  if (node.type === 'triggerNode') return BLOCKS.find((b) => b.group === 'when' && b.sub === (d.triggerType || 'keyword'))
  if (node.type === 'actionNode') {
    const sub = ALIASES[d.actionType] ?? d.actionType ?? 'send_message'
    return BLOCKS.find((b) => b.type === 'actionNode' && b.sub === sub)
  }
  return BLOCKS.find((b) => b.type === node.type)
}

// Names given by default in older versions: not a name chosen by the person
const OLD_NAMES = new Set([
  'Déclencheur', 'Mot-clé reçu', 'Premier message', 'Flow soumis', 'Commande reçue', 'Paiement confirmé', 'Webhook entrant', 'Envoyer un message', 'Envoyer un modèle', 'Envoyer un Flow',
  'Envoyer un formulaire', 'Si / Sinon', 'Patienter', 'Attendre la réponse', 'Lien de paiement', 'Envoyer le catalogue', 'Envoyer un produit', 'Liste de produits', 'Carousel de produits',
  'Ajouter un tag', 'Retirer un tag', 'Ajouter une étiquette', 'Retirer une étiquette', 'Assigner un conseiller', 'Confier à un membre', 'Réponse de l’assistant', 'Google Sheets', 'Agent IA',
  'Requête HTTP', 'Telegram', 'Google Calendar', 'Notion', 'Condition', 'Délai', 'Action',
])
export const titleOf = (node: { type?: string; data: Data }): string => {
  const own = String(node.data.label ?? '').trim()
  return own && !OLD_NAMES.has(own) ? own : (blockOf(node)?.label ?? 'Étape')
}

export const missingOf = (node: BuilderNode) => blockOf(node)?.missing?.(node.data as Data) || null
export const exitsOf = (node: BuilderNode) => blockOf(node)?.exits?.(node.data as Data) ?? null

/** Steps reached from the trigger: the others never run. */
export function reachable(nodes: BuilderNode[], edges: BuilderEdge[]) {
  const seen = new Set<string>()
  const queue = nodes.filter((n) => n.type === 'triggerNode').map((n) => n.id)
  while (queue.length) {
    const id = queue.pop()!
    if (seen.has(id)) continue
    seen.add(id)
    edges.forEach((e) => e.source === id && queue.push(e.target))
  }
  return seen
}

/** Why an automation cannot go live yet: the first step to fix. */
export function problemOf(nodes: BuilderNode[], edges: BuilderEdge[]): { nodeId?: string; text: string } | null {
  if (!nodes.some((n) => n.type === 'triggerNode')) return { text: 'Choisissez ce qui la déclenche.' }
  const live = reachable(nodes, edges)
  const steps = nodes.filter((n) => live.has(n.id) && n.type !== 'triggerNode')
  if (!steps.length) return { text: 'Ajoutez au moins une étape.' }
  for (const n of steps) {
    const missing = missingOf(n)
    if (missing) return { nodeId: n.id, text: `${titleOf(n)} : ${missing.charAt(0).toLowerCase()}${missing.slice(1)}.` }
  }
  return null
}

export const TILE = 64
export const GAP = { x: 224, y: 190 }
/** Half the distance between two exits */
export const EXIT = 18
/** A step grows with its exits */
export const heightOf = (node: BuilderNode) => Math.max(TILE, (exitsOf(node)?.length ?? 1) * 2 * EXIT - 8)
/** Distance to the next column: more room when many exits have to be read */
export const reach = (node: BuilderNode) => GAP.x + ((exitsOf(node)?.length ?? 0) > 2 ? 110 : 0)

/** Left to right, one row per branch. The first branch leaves straight, the others go under. */
export function arrange(nodes: BuilderNode[], edges: BuilderEdge[]): BuilderNode[] {
  const place = new Map<string, { x: number; y: number }>()
  let row = 0
  const lay = (id: string, x: number, shift: number) => {
    const node = nodes.find((n) => n.id === id)
    if (!node || place.has(id)) return
    place.set(id, { x, y: row * GAP.y + shift })
    const below = row + Math.ceil((heightOf(node) - TILE) / GAP.y)
    const order = exitsOf(node)?.map(([exit]) => exit) ?? []
    const out = edges.filter((e) => e.source === id).sort((a, b) => order.indexOf(a.sourceHandle ?? '') - order.indexOf(b.sourceHandle ?? ''))
    let first = true
    for (const e of out) {
      if (place.has(e.target)) continue
      const exit = order.indexOf(e.sourceHandle ?? '')
      if (!first || exit > 0) row++
      first = false
      lay(e.target, x + reach(node), order.length ? shift + (exit > 0 ? EXIT : -EXIT) : shift)
    }
    row = Math.max(row, below)
  }
  const roots = [...nodes.filter((n) => n.type === 'triggerNode'), ...nodes.filter((n) => !edges.some((e) => e.target === n.id))]
  for (const n of [...roots, ...nodes]) {
    if (place.has(n.id)) continue
    if (place.size) row++
    lay(n.id, 0, 0)
  }
  return nodes.map((n) => ({ ...n, position: place.get(n.id)! }))
}
