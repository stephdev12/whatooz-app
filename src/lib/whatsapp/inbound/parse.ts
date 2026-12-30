/** Turns a raw Cloud API message into what Whatooz stores and reacts to. */
export interface InboundMessage {
  wamid: string
  type: string
  text: string
  mediaId: string | null
  /** Customer side of the conversation (recipient for an echo). */
  phone: string
  profileName: string
  timestamp: string
  isEcho: boolean
  contextWamid: string | null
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
    if (value && typeof value === 'object' && !Array.isArray(value)) return flattenFields(value, `${prefix}${key}.`)
    return [`${prefix}${key} : ${Array.isArray(value) ? value.join(', ') : value}`]
  })
}

export function parseInboundMessage(msg: any, value: any, field: string): InboundMessage | null {
  const isEcho = field === 'smb_message_echoes' || msg.message_echoes === true
  const phone = isEcho ? msg.to || msg.from : msg.from
  if (!phone || !msg.id) return null

  const profileName = value.contacts?.find((c: { wa_id: string }) => c.wa_id === phone)?.profile?.name || phone
  let text = ''
  let mediaId: string | null = null
  let flowResponse: Record<string, unknown> | null = null
  let flowToken: string | null = null

  if (MEDIA.includes(msg.type)) {
    text = msg[msg.type]?.caption || `[${msg.type}]`
    mediaId = msg[msg.type]?.id ?? null
  } else if (msg.type === 'interactive' && msg.interactive?.type === 'nfm_reply') {
    const nfm = msg.interactive.nfm_reply
    try {
      flowResponse = JSON.parse(nfm.response_json || '{}')
    } catch {
      flowResponse = { raw: nfm.response_json }
    }
    flowToken = (flowResponse?.flow_token as string) || null
    text = `Formulaire rempli\n${flattenFields(flowResponse).join('\n') || nfm.body || ''}`.trim()
  } else {
    switch (msg.type) {
      case 'text':
        text = msg.text?.body ?? ''
        break
      case 'interactive':
        text = msg.interactive?.button_reply?.title || msg.interactive?.list_reply?.title || '[Réponse interactive]'
        break
      case 'button':
        text = msg.button?.text || '[Bouton]'
        break
      case 'location':
        text = `📍 ${msg.location?.latitude}, ${msg.location?.longitude}`
        break
      case 'contacts':
        text = `Contact partagé : ${msg.contacts?.map((c: any) => c.name?.formatted_name).filter(Boolean).join(', ') || 'sans nom'}`
        break
      case 'reaction':
        text = msg.reaction?.emoji ?? '👍'
        break
      case 'order':
        text = `Nouvelle commande : ${(msg.order?.product_items ?? []).reduce((n: number, i: any) => n + (parseInt(i.quantity) || 1), 0)} article(s)${msg.order?.text ? `\n${msg.order.text}` : ''}`
        break
      default:
        text = `[${msg.type}]`
    }
  }

  return {
    wamid: msg.id,
    type: msg.type || 'text',
    text,
    mediaId,
    phone,
    profileName,
    timestamp: msg.timestamp ? new Date(parseInt(msg.timestamp) * 1000).toISOString() : new Date().toISOString(),
    isEcho,
    contextWamid: msg.context?.id || null,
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
