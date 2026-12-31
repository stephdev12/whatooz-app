import { addressOf } from '@/lib/format'

/** Turns a raw Cloud API message into what Whatooz stores and reacts to. */
export interface InboundMessage {
  wamid: string
  type: string
  text: string
  mediaId: string | null
  /** Customer side of the conversation (recipient for an echo): a number, or a WhatsApp id when it is hidden. */
  phone: string
  /** Their WhatsApp id, given whether the number is hidden or not */
  userId: string | null
  profileName: string | null
  timestamp: string
  isEcho: boolean
  contextWamid: string | null
  /** Button or list line that was tapped */
  choiceId: string | null
  flowResponse: Record<string, unknown> | null
  flowToken: string | null
  productInquiry: string | null
  raw: any
}

const MEDIA = ['image', 'video', 'audio', 'document', 'sticker']

function flattenFields(data: unknown, prefix = ''): string[] {
  if (!data || typeof data !== 'object') return []
  return Object.entries(data).flatMap(([key, value]) => {
    if (key === 'flow_token' || key.startsWith('__')) return []
    const files = Array.isArray(value) && value.filter((f) => f && typeof f === 'object')
    if (files && files.length) return [`${prefix}${key} : ${files.map((f: any) => f.file_name || 'fichier').join(', ')}`]
    if (value && typeof value === 'object' && !Array.isArray(value)) return flattenFields(value, `${prefix}${key}.`)
    return [`${prefix}${key} : ${Array.isArray(value) ? value.join(', ') : value}`]
  })
}

/** What a message says, whatever its kind */
export function contentOf(msg: any): { text: string; mediaId: string | null } {
  const mediaId = MEDIA.includes(msg.type) ? msg[msg.type]?.id ?? null : null
  switch (msg.type) {
    case 'image':
    case 'video':
    case 'audio':
    case 'sticker':
      return { text: msg[msg.type]?.caption || `[${msg.type}]`, mediaId }
    case 'document':
      return { text: msg.document?.caption || msg.document?.filename || '[document]', mediaId }
    case 'text':
      return { text: msg.text?.body ?? '', mediaId }
    case 'interactive':
      return { text: msg.interactive?.button_reply?.title || msg.interactive?.list_reply?.title || msg.interactive?.body?.text || '[Réponse interactive]', mediaId }
    case 'button':
      return { text: msg.button?.text || '[Bouton]', mediaId }
    case 'location':
      return { text: `📍 ${msg.location?.latitude}, ${msg.location?.longitude}`, mediaId }
    case 'contacts':
      return { text: `Contact partagé : ${msg.contacts?.map((c: any) => c.name?.formatted_name || c.phones?.[0]?.phone).filter(Boolean).join(', ') || 'sans nom'}`, mediaId }
    case 'order':
      return {
        text: `Nouvelle commande : ${(msg.order?.product_items ?? []).reduce((n: number, i: any) => n + (parseInt(i.quantity) || 1), 0)} article(s)${msg.order?.text ? `\n${msg.order.text}` : ''}`,
        mediaId,
      }
    case 'media_placeholder':
      return { text: '[Fichier]', mediaId }
    default:
      // Polls, one-time photos and other kinds that Meta does not pass on
      return { text: 'Message à lire dans WhatsApp', mediaId }
  }
}

export function parseInboundMessage(msg: any, value: any, field: string): InboundMessage | null {
  const isEcho = field === 'smb_message_echoes'
  const userId: string | null = (isEcho ? msg.to_user_id : msg.from_user_id) ?? null
  // They tapped "share my number": it is theirs
  const shared = msg.type === 'contacts' && msg.contacts?.[0]?.origin === 'contact_request' ? msg.contacts[0].phones?.[0] : null
  const phone = addressOf(shared?.wa_id || shared?.phone || (isEcho ? msg.to : msg.from)) || userId
  if (!phone || !msg.id) return null

  const profile = value.contacts?.find((c: any) => (userId && c.user_id === userId) || addressOf(c.wa_id) === phone)?.profile
  let { text, mediaId } = contentOf(msg)
  let flowResponse: Record<string, unknown> | null = null
  let flowToken: string | null = null

  if (msg.type === 'interactive' && msg.interactive?.type === 'nfm_reply') {
    const nfm = msg.interactive.nfm_reply
    try {
      flowResponse = JSON.parse(nfm.response_json || '{}')
    } catch {
      flowResponse = { raw: nfm.response_json }
    }
    flowToken = (flowResponse?.flow_token as string) || null
    text = `Formulaire rempli\n${flattenFields(flowResponse).join('\n') || nfm.body || ''}`.trim()
  }

  return {
    wamid: msg.id,
    type: msg.type || 'text',
    text,
    mediaId,
    phone,
    userId,
    profileName: profile?.name || (profile?.username ? `@${profile.username}` : null),
    timestamp: msg.timestamp ? new Date(parseInt(msg.timestamp) * 1000).toISOString() : new Date().toISOString(),
    isEcho,
    contextWamid: msg.context?.id || null,
    choiceId: msg.interactive?.button_reply?.id ?? msg.interactive?.list_reply?.id ?? null,
    flowResponse,
    flowToken,
    productInquiry: isEcho ? null : msg.context?.referred_product?.product_retailer_id ?? null,
    raw: msg,
  }
}

const fold = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim()

/** "article, commande" -> true when one of these words is in the text (whole word, accents ignored). */
export function matchesKeywords(text: string, keywords: string | null | undefined) {
  if (!keywords?.trim()) return true
  const input = ` ${fold(text)} `
  return keywords.split(',').map(fold).filter(Boolean).some((k) => input.includes(` ${k} `))
}

/** The whole message must be the keyword: "stop" unsubscribes, "je ne peux pas stop" does not. */
export function optOutIntent(text: string): 'out' | 'in' | null {
  const word = fold(text)
  if (['STOP', 'ARRET', 'DESABONNER', 'SE DESABONNER', 'UNSUBSCRIBE'].includes(word)) return 'out'
  if (['START', 'REABONNER', 'SE REABONNER'].includes(word)) return 'in'
  return null
}
