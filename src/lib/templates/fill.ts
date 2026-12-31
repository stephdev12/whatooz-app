/**
 * What a person must provide to send an approved template (its variables and media),
 * and how it becomes the message Meta expects. Shared by the app, campaigns and AI connections.
 */
export type FieldKind = 'text' | 'image' | 'video' | 'document' | 'location' | 'link' | 'code' | 'products'
export interface TemplateField {
  key: string
  kind: FieldKind
  label: string
  example?: string
  /** Known by the app: filled in by itself */
  source?: FillSource
}
export type FillSource = 'custom' | 'contact_name' | 'contact_first_name' | 'contact_phone' | 'organization_name'
export type Filling = Record<string, { source?: FillSource | string; customText?: string; fallback?: string } | undefined>
export interface Person {
  id?: string
  name?: string | null
  phone?: string
}

type Component = Record<string, any>
const VARIABLE = /\{\{\s*([\w-]+)\s*\}\}/g
const upper = (v: unknown) => String(v ?? '').toUpperCase()
const variablesOf = (text?: string) => [...(text ?? '').matchAll(VARIABLE)].map((m) => m[1])
const isUrl = (v: unknown): v is string => typeof v === 'string' && /^https?:\/\//.test(v)
/** Meta lends the example file to look at: WhatsApp refuses to send this link, even a fresh one */
const isLent = (url: string) => /^https:\/\/[^/]+\.(whatsapp\.net|fbcdn\.net|fbsbx\.com)\//.test(url)
/** Such a link works for a month: `oe` is its last second, in hexadecimal */
const isExpired = (url: string) => parseInt(url.match(/[?&]oe=([0-9a-f]+)/i)?.[1] ?? '', 16) * 1000 < Date.now() + 3_600_000
const exampleLinks = (c: Component) => [c.example?.header_url?.[0], c.example?.header_handle?.[0]].filter(isUrl)
export const exampleMedia = (c: Component) => exampleLinks(c).find((url) => !isExpired(url))
const isDynamicUrl = (b: Component) => upper(b.type) === 'URL' && (variablesOf(b.url).length > 0 || b.url_type === 'DYNAMIC')

// Older campaigns used several spellings for the same field: all of them are still read
const lookup = (filling: Filling, ...keys: string[]) => keys.map((k) => filling[k]).find(Boolean)

const MEDIA_LABEL: Record<string, string> = { image: 'Image', video: 'Vidéo', document: 'Document' }
const MISSING: Record<string, string> = { image: 'l’image', video: 'la vidéo', document: 'le document' }

/** The example file is only at Meta: a copy of ours is needed to send it. */
export const isOnlyLent = (c: Component): boolean => exampleLinks(c).length > 0 && exampleLinks(c).every(isLent)
export const hasLentMedia = (components: Component[] | null | undefined): boolean =>
  (components ?? []).some((c) => isOnlyLent(c) || (c.cards ?? []).some((card: Component) => hasLentMedia(card.components)))

/** The example file was there, and its link no longer works: Meta has to give a new one. */
export const hasExpiredMedia = (components: Component[] | null | undefined): boolean =>
  (components ?? []).some((c) => (exampleLinks(c).length > 0 && !exampleMedia(c)) || (c.cards ?? []).some((card: Component) => hasExpiredMedia(card.components)))

/** A carousel of catalog products */
const isProducts = (c: Component) => upper(c.type) === 'CAROUSEL' && (c.cards ?? []).some((card: Component) => card.components?.some((p: Component) => upper(p.type) === 'HEADER' && upper(p.format) === 'PRODUCT'))

export function templateFields(components: Component[] | null | undefined): TemplateField[] {
  const fields: TemplateField[] = []
  const texts = (c: Component, prefix: string, examples: string[] = [], where = '') =>
    variablesOf(c.text).forEach((name, i) =>
      fields.push({
        key: `${prefix}${i + 1}`,
        kind: 'text',
        label: c.labels?.[i] || (/^\d+$/.test(name) ? `Information ${name}${where}` : name.replace(/_/g, ' ')),
        example: examples[i],
        source: c.sources?.[i] && c.sources[i] !== 'custom' ? c.sources[i] : undefined,
      })
    )

  for (const c of components ?? []) {
    const type = upper(c.type)
    if (type === 'HEADER') {
      const format = (c.format || 'TEXT').toLowerCase()
      if (format === 'text') texts(c, 'header_', c.example?.header_text, ' du titre')
      else if (format === 'location') fields.push({ key: 'header_location_name', kind: 'location', label: 'Nom du lieu' })
      else if (MEDIA_LABEL[format]) fields.push({ key: 'header_media_url', kind: format as FieldKind, label: MEDIA_LABEL[format], example: exampleMedia(c) })
    } else if (type === 'BODY') {
      texts(c, 'body_', c.example?.body_text?.[0] ?? c.example?.body_text_named_params?.map((p: any) => p.example))
    } else if (type === 'BUTTONS') {
      ;(c.buttons ?? []).forEach((b: Component, i: number) => {
        if (isDynamicUrl(b)) fields.push({ key: `button_${i}_url`, kind: 'link', label: `Fin du lien « ${b.text} »`, example: b.example?.flat?.()[0] })
        if (['COPY_CODE', 'COUPON_CODE'].includes(upper(b.type))) fields.push({ key: `button_${i}_code`, kind: 'code', label: 'Code promo', example: [b.example].flat()[0] })
      })
    } else if (isProducts(c)) {
      // Chosen with the template, never one person at a time
      if (!(c.products?.length >= 2)) fields.push({ key: 'card_products', kind: 'products', label: 'Produits à défiler' })
    } else if (type === 'CAROUSEL') {
      ;(c.cards ?? []).forEach((card: Component, n: number) => {
        const where = `carte ${n + 1}`
        for (const part of card.components ?? []) {
          const t = upper(part.type)
          if (t === 'HEADER' && MEDIA_LABEL[(part.format || 'IMAGE').toLowerCase()]) {
            const kind = (part.format || 'IMAGE').toLowerCase()
            fields.push({ key: `card_${n}_media_url`, kind, label: `${MEDIA_LABEL[kind]}, ${where}`, example: exampleMedia(part) })
          } else if (t === 'BODY') texts(part, `card_${n}_body_`, part.example?.body_text?.[0], `, ${where}`)
          else if (t === 'BUTTONS')
            (part.buttons ?? []).forEach((b: Component, i: number) => {
              if (isDynamicUrl(b)) fields.push({ key: `card_${n}_button_${i}_url`, kind: 'link', label: `Lien, ${where}`, example: b.example?.flat?.()[0] })
            })
        }
      })
    }
  }
  return fields
}

/** What can be filled in without asking: a greeting is followed by the first name. */
export function defaultFilling(components: Component[] | null | undefined): Filling {
  const filling: Filling = {}
  const body = components?.find((c) => upper(c.type) === 'BODY')?.text as string | undefined
  for (const f of templateFields(components)) {
    if (f.source) filling[f.key] = { source: f.source }
    else if (f.key === 'body_1' && /^\W*(bonjour|bonsoir|salut|hello|hi|coucou|cher|chère)[\s,]*\{\{/i.test(body ?? '')) filling[f.key] = { source: 'contact_first_name' }
  }
  return filling
}

const isFilled = (f: Filling[string]) => Boolean(f && ((f.source && f.source !== 'custom') || f.customText?.trim() || f.fallback?.trim()))

/** Fields without a value: a template is never sent with a placeholder in it. */
export const missingFields = (components: Component[] | null | undefined, filling: Filling) =>
  templateFields(components).filter((f) => {
    const n = f.key.match(/^(header|body)_(\d+)$/)
    const value = n ? lookup(filling, f.key, `${n[1]}_{{${n[2]}}}`, `{{${n[2]}}}`, n[2]) : lookup(filling, f.key, f.key.replace(/_url$/, ''))
    const media = ['image', 'video', 'document'].includes(f.kind)
    return f.kind === 'location' || (media && isUrl(f.example)) ? false : media ? !isFilled(value) && !lookup(filling, 'header_image_url', 'header_image', 'header') : !isFilled(value)
  })

export function valueOf(f: Filling[string], person: Person, organization: string, otherwise = ''): string {
  const name = person.name?.trim()
  const direct: Record<string, string | undefined> = {
    contact_first_name: name?.split(/\s+/)[0],
    contact_name: name,
    contact_phone: person.phone,
    organization_name: organization,
    custom: f?.customText?.trim(),
  }
  return direct[f?.source ?? 'custom'] || f?.fallback?.trim() || otherwise
}

export function buildTemplateComponents(components: Component[] | null | undefined, filling: Filling, person: Person, organization: string): Component[] | undefined {
  if (!components?.length) {
    const parameters = Object.values(filling).map((f) => ({ type: 'text', text: valueOf(f, person, organization, 'Client') }))
    return parameters.length ? [{ type: 'body', parameters }] : undefined
  }

  const textParameters = (text: string | undefined, prefix: string) =>
    variablesOf(text).map((name, i) => {
      const own = [`${prefix}${i + 1}`, `${prefix}${name}`, `${prefix}{{${name}}}`]
      const f = lookup(filling, ...own, ...(prefix === 'header_' || prefix === 'body_' ? [`{{${name}}}`, String(i + 1)] : [`body_{{${name}}}`]))
      return { type: 'text', ...(/^\d+$/.test(name) ? {} : { parameter_name: name }), text: valueOf(f, person, organization, 'Client') }
    })
  const media = (c: Component, ...keys: string[]) => {
    const kind = (c.format || 'IMAGE').toLowerCase()
    const link = [valueOf(lookup(filling, ...keys), person, organization), ...exampleLinks(c)].find((url) => isUrl(url) && !isLent(url))
    if (!link) throw new Error(`Il manque ${MISSING[kind] ?? 'le fichier'} de ce modèle : choisissez ${kind === 'document' ? 'un fichier' : `une ${kind === 'video' ? 'vidéo' : 'image'}`} avant de l’envoyer.`)
    const filename = kind === 'document' ? { filename: valueOf(filling.header_document_filename, person, organization, 'Document.pdf') } : {}
    return { type: 'header', parameters: [{ type: kind, [kind]: { link, ...filename } }] }
  }
  const button = (b: Component, i: number, ...prefixes: string[]): Component | null => {
    const type = upper(b.type)
    const index = String(i)
    const f = (suffix: string) => lookup(filling, ...prefixes.flatMap((p) => [`${p}_${suffix}`, p]))
    if (isDynamicUrl(b)) return { type: 'button', sub_type: 'url', index, parameters: [{ type: 'text', text: valueOf(f('url'), person, organization, person.phone || 'x') }] }
    if (type === 'COPY_CODE' || type === 'COUPON_CODE')
      return { type: 'button', sub_type: 'coupon_code', index, parameters: [{ type: 'coupon_code', coupon_code: valueOf(f('code'), person, organization, String([b.example].flat()[0] ?? '')) }] }
    if (type === 'FLOW')
      return { type: 'button', sub_type: 'flow', index, parameters: [{ type: 'action', action: { flow_token: `${b.flow_id ?? 'flow'}_${person.id || person.phone || Date.now()}` } }] }
    return null
  }

  const out: Component[] = []
  for (const c of components) {
    const type = upper(c.type)
    if (type === 'HEADER') {
      const format = upper(c.format || 'TEXT')
      if (format === 'TEXT') {
        const parameters = textParameters(c.text, 'header_')
        if (parameters.length) out.push({ type: 'header', parameters })
      } else if (format === 'LOCATION') {
        const get = (k: string, otherwise: string) => valueOf(filling[`header_location_${k}`], person, organization, otherwise)
        const [latitude, longitude] = [get('latitude', ''), get('longitude', '')]
        if (!latitude || !longitude) throw new Error('Position manquante dans ce modèle')
        out.push({ type: 'header', parameters: [{ type: 'location', location: { latitude, longitude, name: get('name', organization), address: get('address', organization) } }] })
      } else if (['IMAGE', 'VIDEO', 'DOCUMENT'].includes(format)) {
        out.push(media(c, 'header_media_url', 'header_image_url', 'header_document_url', 'header_image', 'header'))
      }
    } else if (type === 'BODY') {
      const parameters = textParameters(c.text, 'body_')
      if (parameters.length) out.push({ type: 'body', parameters })
    } else if (type === 'BUTTONS') {
      out.push(...(c.buttons ?? []).map((b: Component, i: number) => button(b, i, `button_${i}`, `btn_${i}`)).filter(Boolean))
    } else if (isProducts(c)) {
      const products = (c.products ?? []).slice(0, 10)
      if (products.length < 2) throw new Error('Choisissez les produits de ce modèle avant de l’envoyer')
      out.push({
        type: 'carousel',
        cards: products.map((p: Component, n: number) => ({ card_index: n, components: [{ type: 'header', parameters: [{ type: 'product', product: { product_retailer_id: p.retailerId, catalog_id: p.catalogId } }] }] })),
      })
    } else if (type === 'CAROUSEL') {
      const cards = (c.cards ?? []).map((card: Component, n: number) => {
        const parts: Component[] = []
        for (const part of card.components ?? []) {
          const t = upper(part.type)
          if (t === 'HEADER') parts.push(media(part, `card_${n}_media_url`, `card_${n}_image`, `card_${n}_header`))
          else if (t === 'BODY') {
            const parameters = textParameters(part.text, `card_${n}_body_`)
            if (parameters.length) parts.push({ type: 'body', parameters })
          } else if (t === 'BUTTONS') {
            parts.push(...(part.buttons ?? []).map((b: Component, i: number) => button(b, i, `card_${n}_button_${i}`, `button_${i}`)).filter(Boolean))
          }
        }
        return { card_index: n, components: parts }
      })
      if (cards.length) out.push({ type: 'carousel', cards })
    }
  }
  return out.length ? out : undefined
}

/** The text a customer reads, to show it in the conversation. */
export function renderTemplate(components: Component[] | null | undefined, sent: Component[] | undefined, fallback: string) {
  const part = (type: string) => {
    const text = components?.find((c) => upper(c.type) === type && (type !== 'HEADER' || upper(c.format || 'TEXT') === 'TEXT'))?.text as string | undefined
    const values = sent?.find((c) => upper(c.type) === type)?.parameters ?? []
    let i = 0
    return text?.replace(VARIABLE, () => values[i++]?.text ?? '')
  }
  return [part('HEADER'), part('BODY')].filter(Boolean).join('\n\n') || fallback
}
