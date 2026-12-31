export type TemplateStatus = 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'PAUSED' | 'DISABLED'
export type TemplateCategory = 'MARKETING' | 'UTILITY' | 'AUTHENTICATION'
export type TemplateType = 'STANDARD' | 'MEDIA_CAROUSEL' | 'PRODUCT_CAROUSEL'

export interface TemplateVariable {
  id: string
  position?: number
  name?: string
  example: string
  /** What it stands for, in the person's words */
  label?: string
  /** Filled in on its own when sending: see FillSource */
  source?: string
}

export interface TemplateMedia {
  type: 'IMAGE' | 'VIDEO' | 'DOCUMENT'
  /** Our own copy, sent to customers */
  mediaUrl?: string
  mediaFilename?: string
  /** Meta's copy, for the review */
  mediaHandle?: string
}

export type TemplateHeader = { type: 'NONE' } | { type: 'TEXT'; text: string; variables?: TemplateVariable[] } | TemplateMedia | { type: 'LOCATION' }

export type TemplateButton =
  | { type: 'QUICK_REPLY'; text: string }
  | { type: 'URL'; text: string; url: string; variables?: TemplateVariable[] }
  | { type: 'PHONE_NUMBER'; text: string; phoneNumber: string }
  | { type: 'FLOW'; text: string; flow: { flowId?: string; screen?: string; /** Its first page waits for live data */ exchange?: boolean } }
  | { type: 'COPY_CODE'; text?: string; example: string }

export interface CarouselCard {
  media: { type: 'IMAGE' | 'VIDEO'; mediaUrl?: string; mediaHandle?: string; mediaFilename?: string }
  body?: string
  buttons: TemplateButton[]
}

/** A product of the Meta catalog. Chosen freely: Meta only approves the message around it. */
export interface CarouselProduct {
  retailerId: string
  catalogId: string
  name: string
  imageUrl?: string
  price?: string
}

/** What the editor saves. */
export interface TemplateDefinition {
  /** Meta's name: lowercase letters, digits and underscores */
  name: string
  /** The name as typed */
  title?: string
  type: TemplateType
  category: TemplateCategory
  language: string
  header?: TemplateHeader
  body: { text: string; parameterFormat?: 'POSITIONAL' | 'NAMED'; variables?: TemplateVariable[] }
  footer?: { text: string }
  buttons?: TemplateButton[]
  carousel?: { type: 'MEDIA' | 'PRODUCT'; cards: CarouselCard[]; products?: CarouselProduct[] }
  /** Changed since Meta last saw it */
  pending?: boolean
}

/** Meta accepts cards to swipe in a promotion only. */
export const categoryOf = (t: Pick<TemplateDefinition, 'category' | 'carousel'>): TemplateCategory => (t.carousel?.type === 'PRODUCT' || t.carousel?.cards.length ? 'MARKETING' : t.category)

export interface TemplateRow {
  id: string
  name: string
  category: TemplateCategory
  language: string
  status: TemplateStatus
  definition_json: TemplateDefinition | null
  compiled_payload: unknown
  meta_template_id: string | null
  rejection_reason: string | null
  updated_at: string
}

export const LANGUAGES = [
  ['fr', 'Français'],
  ['en', 'Anglais'],
  ['en_US', 'Anglais (États-Unis)'],
  ['es', 'Espagnol'],
  ['pt_PT', 'Portugais'],
  ['de', 'Allemand'],
  ['ar', 'Arabe'],
] as const
