import type { TemplateButton, TemplateDefinition, TemplateVariable } from './types'

/** Meta's format of a message template. */
export interface MetaTemplatePayload {
  name: string
  language: string
  category: string
  components: Record<string, any>[]
}

const inOrder = (variables: TemplateVariable[] = []) => [...variables].sort((a, b) => (a.position ?? 0) - (b.position ?? 0))

function button(b: TemplateButton): Record<string, any> {
  switch (b.type) {
    case 'QUICK_REPLY':
      return { type: b.type, text: b.text }
    case 'URL':
      return { type: b.type, text: b.text, url: b.url, ...(b.variables?.length && { example: [b.variables.map((v) => v.example)] }) }
    case 'PHONE_NUMBER':
      return { type: b.type, text: b.text, phone_number: b.phoneNumber }
    case 'COPY_CODE':
      return { type: b.type, example: b.example }
    case 'FLOW':
      return { type: b.type, text: b.text, flow_id: b.flow.flowId, ...(b.flow.exchange ? { flow_action: 'data_exchange' } : { flow_action: 'navigate', navigate_screen: b.flow.screen || 'SCREEN_A' }) }
  }
}
/** Meta refuses quick replies mixed with the others: they are kept together. */
const grouped = (buttons: TemplateButton[]) => [...buttons.filter((b) => b.type === 'QUICK_REPLY'), ...buttons.filter((b) => b.type !== 'QUICK_REPLY')].map(button)

const media = (m: { type: string; mediaHandle?: string }) => ({ type: 'HEADER', format: m.type, ...(m.mediaHandle && { example: { header_handle: [m.mediaHandle] } }) })

export function compileTemplate(t: TemplateDefinition): MetaTemplatePayload {
  const components: Record<string, any>[] = []
  const cards = t.carousel?.cards ?? []
  const products = t.carousel?.type === 'PRODUCT'
  const { header } = t

  if (!cards.length && !products && header && header.type !== 'NONE') {
    if (header.type === 'TEXT') {
      const examples = inOrder(header.variables).map((v) => v.example)
      components.push({ type: 'HEADER', format: 'TEXT', text: header.text, ...(examples.length && { example: { header_text: examples } }) })
    } else components.push(header.type === 'LOCATION' ? { type: 'HEADER', format: 'LOCATION' } : media(header))
  }

  const variables = inOrder(t.body.variables)
  components.push({
    type: 'BODY',
    text: t.body.text,
    ...(variables.length && {
      example:
        t.body.parameterFormat === 'NAMED'
          ? { body_text_named_params: variables.map((v) => ({ param_name: v.name, example: v.example })) }
          : { body_text: [variables.map((v) => v.example)] },
    }),
  })

  if (products) {
    // Two sample cards are enough for the review, whatever the number sent later
    const card = { components: [{ type: 'HEADER', format: 'PRODUCT' }, { type: 'BUTTONS', buttons: [{ type: 'SPM', text: 'Voir' }] }] }
    components.push({ type: 'CAROUSEL', cards: [card, card] })
  } else if (cards.length) {
    components.push({
      type: 'CAROUSEL',
      cards: cards.map((c) => ({
        components: [
          media(c.media),
          ...(c.body?.trim() ? [{ type: 'BODY', text: c.body.trim() }] : []),
          ...(c.buttons.length ? [{ type: 'BUTTONS', buttons: grouped(c.buttons) }] : []),
        ],
      })),
    })
  } else {
    if (t.footer?.text?.trim()) components.push({ type: 'FOOTER', text: t.footer.text.trim() })
    if (t.buttons?.length) components.push({ type: 'BUTTONS', buttons: grouped(t.buttons) })
  }
  return { name: t.name, language: t.language, category: t.category, components }
}

/**
 * The parts of a saved template: what Meta approved, completed with what only we know
 * (our copy of the pictures, the name and origin of each variable).
 */
export function componentsOf(row: { compiled_payload?: any; definition_json?: TemplateDefinition | null }): Record<string, any>[] {
  const known = row.definition_json?.body ? row.definition_json : null
  const approved = Array.isArray(row.compiled_payload) ? row.compiled_payload : (row.compiled_payload?.components ?? [])
  const components: Record<string, any>[] = approved.length ? approved : known ? compileTemplate(known).components : []
  if (!known) return components
  const ours = (part: any, m?: { type: string; mediaUrl?: string }) => (m?.mediaUrl && m.type === part.format ? { ...part, example: { ...part.example, header_url: [m.mediaUrl] } } : part)
  return components.map((c) => {
    if (c.type === 'HEADER') return ours(c, known.header as any)
    if (c.type === 'BODY') {
      const variables = inOrder(known.body.variables)
      return { ...c, labels: variables.map((v) => v.label), sources: variables.map((v) => v.source) }
    }
    if (c.type === 'CAROUSEL' && known.carousel?.type === 'PRODUCT') return { ...c, products: known.carousel.products ?? [] }
    if (c.type === 'CAROUSEL')
      return { ...c, cards: c.cards.map((card: any, i: number) => ({ ...card, components: card.components.map((p: any) => (p.type === 'HEADER' ? ours(p, known.carousel?.cards[i]?.media) : p)) })) }
    return c
  })
}
