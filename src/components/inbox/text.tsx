import type { ReactNode } from 'react'
import type { IconName } from '@/components/ui/icon'

const KIND: Record<string, { icon: IconName; label: string }> = {
  image: { icon: 'image', label: 'Photo' },
  sticker: { icon: 'smile', label: 'Sticker' },
  video: { icon: 'video', label: 'Vidéo' },
  audio: { icon: 'mic', label: 'Message vocal' },
  document: { icon: 'file', label: 'Document' },
  location: { icon: 'location', label: 'Position' },
  contacts: { icon: 'contacts', label: 'Contact' },
  order: { icon: 'cart', label: 'Commande' },
  product: { icon: 'product', label: 'Produit' },
  template: { icon: 'template', label: 'Modèle' },
  flow: { icon: 'form', label: 'Formulaire' },
}
export const kindOf = (type: string) => KIND[type]

/** Cleans what older versions stored: "[image]: légende", "[Template: x]", "\n" written out. */
export function readable(raw: string | null | undefined): { text: string; kind?: { icon: IconName; label: string } } {
  const text = (raw ?? '').replace(/\\n/g, '\n').replace(/^📋 \*\*\[Formulaire Flow complété\]\*\*/, 'Formulaire rempli').replace(/^- \*\*(.+?)\*\*: /gm, '$1 : ').trim()
  const media = text.match(/^\[(image|video|audio|document|sticker|IMAGE|VIDEO|AUDIO|DOCUMENT)\]:?\s*([\s\S]*)$/)
  if (media) return { text: media[2], kind: KIND[media[1].toLowerCase()] }
  const template = text.match(/^\[(?:Template: |Campagne: .*?\] Template: )(.+?)\]?$/)
  if (template) return { text: template[1].replace(/_/g, ' '), kind: KIND.template }
  const flow = text.match(/^\[WhatsApp Flow: (.+)\]$/)
  if (flow) return { text: flow[1], kind: KIND.flow }
  return { text }
}

/** One line for lists: "Photo", "Vous : D’accord"… */
export function preview(raw: string | null | undefined) {
  const { text, kind } = readable(raw)
  return { icon: kind?.icon, text: text.replace(/\s+/g, ' ') || kind?.label || '' }
}

export const isEmojiOnly = (text: string) => text.length <= 24 && /^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|\s)+$/u.test(text) && /\p{Extended_Pictographic}/u.test(text)

const RULES: [RegExp, (inner: string, key: number) => ReactNode][] = [
  [/https?:\/\/[^\s<]+[^\s<.,;:!?)»"']/, (url, k) => <a key={k} href={url} target="_blank" rel="noopener noreferrer" className="underline decoration-foreground/30 underline-offset-2 hover:decoration-foreground">{url}</a>],
  [/```([\s\S]+?)```/, (t, k) => <code key={k} className="font-mono text-[0.92em]">{t}</code>],
  [/(?<![\p{L}\d*])\*(?!\s)([^*\n]+?)(?<!\s)\*(?![\p{L}\d*])/u, (t, k) => <strong key={k} className="font-semibold">{format(t)}</strong>],
  [/(?<![\p{L}\d_])_(?!\s)([^_\n]+?)(?<!\s)_(?![\p{L}\d_])/u, (t, k) => <em key={k}>{format(t)}</em>],
  [/(?<![\p{L}\d~])~(?!\s)([^~\n]+?)(?<!\s)~(?![\p{L}\d~])/u, (t, k) => <s key={k}>{format(t)}</s>],
]

/** WhatsApp formatting (*gras*, _italique_, ~barré~) and links. */
export function format(text: string): ReactNode {
  const parts: ReactNode[] = []
  let rest = text
  for (let k = 0; rest && k < 200; k++) {
    let first: { at: number; match: RegExpMatchArray; render: (inner: string, key: number) => ReactNode } | null = null
    for (const [rule, render] of RULES) {
      const match = rest.match(rule)
      if (match && (!first || match.index! < first.at)) first = { at: match.index!, match, render }
    }
    if (!first) break
    if (first.at) parts.push(rest.slice(0, first.at))
    parts.push(first.render(first.match[1] ?? first.match[0], k))
    rest = rest.slice(first.at + first.match[0].length)
  }
  return parts.length ? [...parts, rest] : rest
}
