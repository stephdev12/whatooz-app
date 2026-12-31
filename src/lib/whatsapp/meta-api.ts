/**
 * Meta WhatsApp Cloud API client — simplified from WaCRM.
 *
 * All functions use named parameters to avoid the swapped-args bugs
 * that plagued positional signatures.
 */

import { isUserId } from '@/lib/format'
import { META_API_BASE } from './config'
import { explain, MetaError } from './errors'

// ============================================================
// Error handling
// ============================================================

interface MetaErrorResponse {
  error?: {
    message?: string
    code?: number
    type?: string
    error_subcode?: number
    error_user_title?: string
    error_user_msg?: string
    error_data?: { details?: string; [key: string]: any }
    fbtrace_id?: string
  }
}

/** Meta writes its explanations in the language asked */
const IN_FRENCH = '?locale=fr_FR'

export async function throwMetaError(
  response: Response,
  fallback: string
): Promise<never> {
  let message = fallback
  let code: number | undefined
  try {
    const data = (await response.json()) as MetaErrorResponse
    console.error(`[Meta API Error HTTP ${response.status}]`, JSON.stringify(data, null, 2))
    if (data.error) {
      const parts: string[] = []
      if (data.error.message) parts.push(data.error.message)
      if (data.error.error_user_title) parts.push(`(${data.error.error_user_title})`)
      if (data.error.error_user_msg) parts.push(data.error.error_user_msg)
      if (data.error.error_data?.details) parts.push(`Détails: ${data.error.error_data.details}`)
      code = data.error.code
      if (parts.length > 0) message = parts.join(' — ')
      // Written by Meta for the person, without the technical part
      message = explain(code) ?? explain(data.error.error_subcode) ?? data.error.error_user_msg ?? message
    }
  } catch (err) {
    console.error('[Meta API Error could not be parsed as JSON]', err)
  }
  throw new MetaError(message, code)
}

// ============================================================
// Phone number verification
// ============================================================

export interface MetaPhoneInfo {
  id: string
  display_phone_number: string
  verified_name?: string
  quality_rating?: string
  /** The number also lives in the WhatsApp Business app of a phone */
  is_on_biz_app?: boolean
  /** CLOUD_API once the number can send from here */
  platform_type?: string
}

export async function verifyPhoneNumber(args: {
  phoneNumberId: string
  accessToken: string
}): Promise<MetaPhoneInfo> {
  const { phoneNumberId, accessToken } = args
  const url = `${META_API_BASE}/${phoneNumberId}?fields=id,display_phone_number,verified_name,quality_rating,is_on_biz_app,platform_type`
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  if (!response.ok) {
    await throwMetaError(response, `Meta API error: ${response.status}`)
  }
  return response.json()
}

// ============================================================
// Send text message
// ============================================================

/** A person is reached by number, or by the id Meta gives when they hide it behind a username. */
const recipientOf = (to: string) => (isUserId(to) ? { recipient: to } : { to })

export interface MetaSendResult {
  messageId: string
}

export async function sendTextMessage(args: {
  phoneNumberId: string
  accessToken: string
  to: string
  text: string
  contextMessageId?: string
}): Promise<MetaSendResult> {
  const { phoneNumberId, accessToken, to, text, contextMessageId } = args
  const url = `${META_API_BASE}/${phoneNumberId}/messages`
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      ...recipientOf(to),
      ...(contextMessageId ? { context: { message_id: contextMessageId } } : {}),
      type: 'text',
      text: { preview_url: true, body: text },
    }),
  })
  if (!response.ok) {
    await throwMetaError(response, 'Failed to send text message')
  }
  const data = await response.json()
  return { messageId: data.messages?.[0]?.id ?? '' }
}

// ============================================================
// Send template message
// ============================================================

export async function sendTemplateMessage(args: {
  phoneNumberId: string
  accessToken: string
  to: string
  templateName: string
  languageCode: string
  components?: Array<Record<string, unknown>>
}): Promise<MetaSendResult> {
  const { phoneNumberId, accessToken, to, templateName, languageCode, components } = args
  const url = `${META_API_BASE}/${phoneNumberId}/messages`

  const template: Record<string, unknown> = {
    name: templateName,
    language: { code: languageCode },
  }

  // Recursive function to sanitize template components
  const sanitizeComponents = (comps: any[]): any[] => {
    if (!comps || !Array.isArray(comps)) return [];
    
    return comps.map(comp => {
      // Clean up carousel cards recursively
      if (comp.type === 'carousel' && Array.isArray(comp.cards)) {
        const sanitizedCards = comp.cards.map((card: any) => {
          return {
            ...card,
            components: sanitizeComponents(card.components)
          };
        });
        return { ...comp, cards: sanitizedCards };
      }
      
      // Clean up parameters array for other components
      if (comp.parameters && Array.isArray(comp.parameters)) {
        const validParams = comp.parameters.filter((param: any) => {
          if (!param || !param.type) return false;
          const pType = param.type;
          
          if (pType === 'text') {
            return typeof param.text === 'string' && param.text.trim().length > 0;
          }
          if (['image', 'video', 'document', 'audio'].includes(pType)) {
            const mediaObj = param[pType];
            return mediaObj && (
              (typeof mediaObj.link === 'string' && mediaObj.link.startsWith('http')) || 
              (typeof mediaObj.id === 'string' && mediaObj.id.trim().length > 0)
            );
          }
          if (pType === 'location') {
            return param.location && param.location.latitude != null && param.location.longitude != null;
          }
          return true; // Keep other types (like coupon_code, etc) if we don't strictly know them
        });
        
        return { ...comp, parameters: validParams };
      }
      
      return comp;
    }).filter(comp => {
      // Keep carousel components as long as they have cards
      if (comp.type === 'carousel') return comp.cards && comp.cards.length > 0;
      
      // For all other components (header, body, buttons), they MUST have valid parameters array
      // Meta API will throw "header component parameter should not be empty" if we send empty parameters
      return comp.parameters && Array.isArray(comp.parameters) && comp.parameters.length > 0;
    });
  };

  if (components?.length) {
    const validComponents = sanitizeComponents(components);
    if (validComponents.length > 0) {
      template.components = validComponents;
    }
  }

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      ...recipientOf(to),
      type: 'template',
      template,
    }),
  })
  if (!response.ok) {
    await throwMetaError(response, 'Failed to send template message')
  }
  const data = await response.json()
  return { messageId: data.messages?.[0]?.id ?? '' }
}

// ============================================================
// Send media message
// ============================================================

export type MediaKind = 'image' | 'video' | 'document' | 'audio'

export async function sendMediaMessage(args: {
  phoneNumberId: string
  accessToken: string
  to: string
  mediaKind: MediaKind
  mediaUrl?: string
  mediaId?: string
  caption?: string
  filename?: string
  contextMessageId?: string
}): Promise<MetaSendResult> {
  const { phoneNumberId, accessToken, to, mediaKind, mediaUrl, mediaId, caption, filename, contextMessageId } = args
  const url = `${META_API_BASE}/${phoneNumberId}/messages`

  const mediaPayload: Record<string, string> = mediaId ? { id: mediaId } : { link: mediaUrl! }
  if (caption) mediaPayload.caption = caption
  if (filename && mediaKind === 'document') mediaPayload.filename = filename

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      ...recipientOf(to),
      ...(contextMessageId ? { context: { message_id: contextMessageId } } : {}),
      type: mediaKind,
      [mediaKind]: mediaPayload,
    }),
  })
  if (!response.ok) {
    await throwMetaError(response, `Failed to send ${mediaKind} message`)
  }
  const data = await response.json()
  return { messageId: data.messages?.[0]?.id ?? '' }
}

// ============================================================
// Template management (CRUD via Graph API)
// ============================================================

export interface MetaTemplateComponent {
  type: 'HEADER' | 'BODY' | 'FOOTER' | 'BUTTONS'
  format?: 'TEXT' | 'IMAGE' | 'VIDEO' | 'DOCUMENT'
  text?: string
  buttons?: Array<Record<string, unknown>>
  example?: {
    header_text?: string[]
    body_text?: string[][]
  }
  [key: string]: unknown
}

export interface MetaTemplate {
  id: string
  name: string
  language: string
  status: string
  category: string
  components?: MetaTemplateComponent[]
  quality_score?: { score: string }
}

/**
 * List all message templates for a WhatsApp Business Account.
 */
export async function listTemplates(args: {
  wabaId: string
  accessToken: string
}): Promise<MetaTemplate[]> {
  const { wabaId, accessToken } = args
  const url = `${META_API_BASE}/${wabaId}/message_templates?fields=id,name,language,status,category,components,rejected_reason,quality_score&limit=250`
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  if (!response.ok) {
    await throwMetaError(response, 'Échec de récupération des templates depuis Meta')
  }
  const data = await response.json()
  return data.data ?? []
}

// ============================================================
// Resumable Upload (Media handles for template headers)
// ============================================================

export interface UploadResumableMediaArgs {
  appId: string
  accessToken: string
  fileName: string
  mimeType: string
  bytes: Uint8Array
}

/**
 * Upload a file via Meta Resumable Upload API and return the media handle
 * required for template media headers (example.header_handle).
 */
export async function uploadResumableMedia(
  args: UploadResumableMediaArgs
): Promise<{ handle: string }> {
  const { appId, accessToken, fileName, mimeType, bytes } = args

  // Step 1 — start upload session
  const startParams = new URLSearchParams({
    file_name: fileName,
    file_length: String(bytes.byteLength),
    file_type: mimeType,
    access_token: accessToken,
  })
  const startRes = await fetch(
    `${META_API_BASE}/${appId}/uploads?${startParams.toString()}`,
    { method: 'POST' }
  )
  if (!startRes.ok) {
    await throwMetaError(startRes, `Échec de l'initialisation de l'upload d'image sur Meta`)
  }
  const startData = (await startRes.json()) as { id?: string }
  if (!startData.id) {
    throw new Error('Resumable upload n’a pas retourné de session id.')
  }

  // Step 2 — upload file bytes
  const uploadRes = await fetch(`${META_API_BASE}/${startData.id}`, {
    method: 'POST',
    headers: {
      Authorization: `OAuth ${accessToken}`,
      file_offset: '0',
    },
    body: bytes as unknown as BodyInit,
  })
  if (!uploadRes.ok) {
    await throwMetaError(uploadRes, `Échec du téléversement du média sur Meta`)
  }
  const uploadData = (await uploadRes.json()) as { h?: string }
  if (!uploadData.h) {
    throw new Error('Resumable upload n’a pas retourné de handle de fichier.')
  }
  return { handle: uploadData.h }
}

/**
 * Download an image URL or process raw bytes and generate a Meta Resumable Upload handle.
 */
export async function getHeaderHandleForImage(args: {
  appId: string
  accessToken: string
  imageUrl?: string
  imageBytes?: Uint8Array
  mimeType?: string
}): Promise<string> {
  const { appId, accessToken, imageUrl, imageBytes, mimeType = 'image/jpeg' } = args

  let bytes = imageBytes
  let resolvedMime = mimeType

  if (!bytes && imageUrl) {
    const res = await fetch(imageUrl, {
      signal: AbortSignal.timeout(15_000),
    })
    if (!res.ok) {
      throw new Error(`Impossible de télécharger l'image d'exemple depuis l'URL (${res.status})`)
    }
    const contentType = (res.headers.get('content-type') || 'image/jpeg').split(';')[0].trim().toLowerCase()
    if (contentType.includes('png')) resolvedMime = 'image/png'
    else resolvedMime = 'image/jpeg'
    bytes = new Uint8Array(await res.arrayBuffer())
  }

  if (!bytes || bytes.byteLength === 0) {
    throw new Error('Aucun contenu image fourni pour l’en-tête du template.')
  }

  const fileName = resolvedMime === 'image/png' ? 'header.png' : 'header.jpg'
  const { handle } = await uploadResumableMedia({
    appId,
    accessToken,
    fileName,
    mimeType: resolvedMime,
    bytes,
  })
  return handle
}

/**
 * Create a new message template.
 */
export async function createTemplate(args: {
  wabaId: string
  accessToken: string
  name: string
  language: string
  category: string
  components: Array<Record<string, unknown>>
}): Promise<{ id: string; status: string; category?: string }> {
  const { wabaId, accessToken, name, language, category, components } = args
  const url = `${META_API_BASE}/${wabaId}/message_templates${IN_FRENCH}`

  // Format components and inject auto-examples for variables if not provided
  const formattedComponents = components.map((comp) => {
    if (comp.type === 'BODY' && typeof comp.text === 'string') {
      const variableMatches = comp.text.match(/\{\{(\d+)\}\}/g)
      if (variableMatches && variableMatches.length > 0 && !comp.example) {
        const samples = variableMatches.map((_, i) => `Exemple${i + 1}`)
        return {
          ...comp,
          example: {
            body_text: [samples],
          },
        }
      }
    }
    return comp
  })

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ name, language, category, components: formattedComponents }),
  })
  if (!response.ok) {
    await throwMetaError(response, 'Échec de création du template sur Meta')
  }
  const data = await response.json()
  return {
    id: String(data.id),
    status: typeof data.status === 'string' ? data.status : 'PENDING',
    category: typeof data.category === 'string' ? data.category : category,
  }
}

/**
 * Update an existing message template on Meta.
 * Meta Graph API: POST /{template_id}
 */
export async function updateTemplate(args: {
  templateId: string
  accessToken: string
  components: Array<Record<string, unknown>>
}): Promise<{ success: boolean }> {
  const { templateId, accessToken, components } = args
  const url = `${META_API_BASE}/${templateId}`

  const formattedComponents = components.map((comp) => {
    if (comp.type === 'BODY' && typeof comp.text === 'string') {
      const variableMatches = comp.text.match(/\{\{(\d+)\}\}/g)
      if (variableMatches && variableMatches.length > 0 && !comp.example) {
        const samples = variableMatches.map((_, i) => `Exemple${i + 1}`)
        return {
          ...comp,
          example: {
            body_text: [samples],
          },
        }
      }
    }
    return comp
  })

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ components: formattedComponents }),
  })
  if (!response.ok) {
    await throwMetaError(response, 'Échec de la modification du template sur Meta')
  }
  return { success: true }
}

/**
 * Delete a message template by name.
 */
/** Replaces the content of a template Meta already has. It is reviewed again. */
export async function editTemplate(args: { accessToken: string; templateId: string; category?: string; components: Array<Record<string, unknown>> }): Promise<void> {
  const { accessToken, templateId, category, components } = args
  const response = await fetch(`${META_API_BASE}/${templateId}${IN_FRENCH}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ ...(category && { category }), components }),
  })
  if (!response.ok) await throwMetaError(response, 'Modification refusée par Meta')
}

export async function deleteTemplate(args: {
  wabaId: string
  accessToken: string
  templateName: string
  hsmId?: string
}): Promise<void> {
  const { wabaId, accessToken, templateName, hsmId } = args
  const params = new URLSearchParams({ name: templateName })
  if (hsmId) params.set('hsm_id', hsmId)

  const url = `${META_API_BASE}/${wabaId}/message_templates?${params.toString()}`
  const response = await fetch(url, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  if (response.status === 404) return
  if (!response.ok) {
    await throwMetaError(response, 'Échec de suppression du template sur Meta')
  }
}

// ============================================================
// Mark messages as read
// ============================================================

export async function markAsRead(args: {
  phoneNumberId: string
  accessToken: string
  messageId: string
}): Promise<void> {
  const { phoneNumberId, accessToken, messageId } = args
  const url = `${META_API_BASE}/${phoneNumberId}/messages`
  await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      status: 'read',
      message_id: messageId,
    }),
  })
}

/** Shows "typing…" to the customer, for 25 seconds at most, and marks their message as read. */
export async function markAsTyping(args: { phoneNumberId: string; accessToken: string; messageId: string }): Promise<void> {
  await fetch(`${META_API_BASE}/${args.phoneNumberId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${args.accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', status: 'read', message_id: args.messageId, typing_indicator: { type: 'text' } }),
  })
}

// ============================================================
// WhatsApp Embedded Signup & OAuth Helpers
// ============================================================

export interface MetaTokenExchangeResult {
  access_token: string
  token_type?: string
  expires_in?: number
}

/**
 * Exchange the short-lived authorization code from Embedded Signup
 * for a business access token.
 */
export async function exchangeCodeForToken(args: {
  code: string
  redirectUri?: string
}): Promise<MetaTokenExchangeResult> {
  const appId = process.env.NEXT_PUBLIC_META_APP_ID || process.env.META_APP_ID
  const appSecret = process.env.META_APP_SECRET

  if (!appId || !appSecret) {
    throw new Error('META_APP_ID ou META_APP_SECRET manquant dans les variables d’environnement')
  }

  const url = new URL(`${META_API_BASE}/oauth/access_token`)
  url.searchParams.set('client_id', appId)
  url.searchParams.set('client_secret', appSecret)
  url.searchParams.set('code', args.code)
  if (args.redirectUri) {
    url.searchParams.set('redirect_uri', args.redirectUri)
  }

  const response = await fetch(url.toString(), { method: 'GET' })
  if (!response.ok) {
    await throwMetaError(response, 'Échec de l’échange du code OAuth Meta')
  }

  return response.json()
}

export interface GranularScope {
  scope: string
  target_ids?: string[]
}

export interface DebugTokenResult {
  app_id: string
  is_valid: boolean
  organization_id?: string
  granular_scopes?: GranularScope[]
}

/**
 * Inspect an access token to discover associated WABA IDs.
 */
export async function debugTokenInfo(args: {
  inputToken: string
}): Promise<DebugTokenResult> {
  const appId = process.env.NEXT_PUBLIC_META_APP_ID || process.env.META_APP_ID
  const appSecret = process.env.META_APP_SECRET

  const url = `${META_API_BASE}/debug_token?input_token=${encodeURIComponent(
    args.inputToken
  )}&access_token=${appId}|${appSecret}`

  const response = await fetch(url)
  if (!response.ok) {
    await throwMetaError(response, 'Échec de vérification du jeton Meta debug_token')
  }

  const json = await response.json()
  return json.data
}

/**
 * Fetch phone numbers associated with a WABA.
 */
export async function getWabaPhoneNumbers(args: {
  wabaId: string
  accessToken: string
}): Promise<MetaPhoneInfo[]> {
  const { wabaId, accessToken } = args
  const url = `${META_API_BASE}/${wabaId}/phone_numbers?fields=id,display_phone_number,verified_name,quality_rating,is_on_biz_app,platform_type`
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  if (!response.ok) {
    await throwMetaError(response, 'Échec de récupération des numéros de téléphone du WABA')
  }
  const json = await response.json()
  return json.data || []
}

/** Lets Meta forward the messages of an account to us. The events themselves are chosen in the app settings. */
export async function subscribeWabaToApp(args: { wabaId: string; accessToken: string }): Promise<void> {
  const response = await fetch(`${META_API_BASE}/${args.wabaId}/subscribed_apps`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${args.accessToken}` },
  })
  if (!response.ok) await throwMetaError(response, 'Meta refuse de nous transmettre les messages de ce compte')
}

/** Opens a number to sending. The PIN becomes its two-step code, or must be the one it already has. */
export async function registerNumber(args: { phoneNumberId: string; accessToken: string; pin: string }): Promise<void> {
  const response = await fetch(`${META_API_BASE}/${args.phoneNumberId}/register`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${args.accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', pin: args.pin }),
  })
  if (!response.ok) await throwMetaError(response, 'Meta refuse d’activer ce numéro')
}

/**
 * Asks for the address book or the past messages of a number also used in the WhatsApp Business app.
 * Accepted once each, within 24 hours of the connection; the answer comes by webhook.
 */
export async function requestAppData(args: { phoneNumberId: string; accessToken: string; kind: 'smb_app_state_sync' | 'history' }): Promise<void> {
  const response = await fetch(`${META_API_BASE}/${args.phoneNumberId}/smb_app_data`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${args.accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', sync_type: args.kind }),
  })
  if (!response.ok) await throwMetaError(response, 'Meta refuse la reprise des conversations')
}

// ============================================================
// WhatsApp Flows (Meta Native Flows API)
// ============================================================

export interface MetaFlow {
  id: string
  name: string
  status: 'DRAFT' | 'PUBLISHED' | 'DEPRECATED'
  categories?: string[]
  validation_errors?: Array<{ error: string }>
  flow_json?: any
}

/**
 * List WhatsApp Flows associated with a WABA.
 */
export async function listWabaFlows(args: {
  wabaId: string
  accessToken: string
}): Promise<MetaFlow[]> {
  const { wabaId, accessToken } = args
  const url = `${META_API_BASE}/${wabaId}/flows?fields=id,name,status,categories,validation_errors`
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  if (!response.ok) {
    await throwMetaError(response, 'Échec de récupération des Flows depuis Meta')
  }
  const json = await response.json()
  return json.data || []
}

/**
 * Get detailed information for a specific Meta Flow.
 */
export async function getWabaFlowDetails(args: {
  flowId: string
  accessToken: string
}): Promise<MetaFlow> {
  const { flowId, accessToken } = args
  const url = `${META_API_BASE}/${flowId}?fields=id,name,status,categories,validation_errors`
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  if (!response.ok) {
    await throwMetaError(response, 'Échec de récupération des détails du Flow Meta')
  }
  return response.json()
}

/** The form's content: Meta gives a link to it, valid a short time. */
export async function getWabaFlowJson(args: { flowId: string; accessToken: string }): Promise<any | null> {
  const response = await fetch(`${META_API_BASE}/${args.flowId}/assets`, { headers: { Authorization: `Bearer ${args.accessToken}` } })
  if (!response.ok) await throwMetaError(response, 'Formulaire illisible chez Meta')
  const { data } = await response.json()
  const link = data?.find((a: any) => a.asset_type === 'FLOW_JSON')?.download_url
  if (!link) return null
  const file = await fetch(link)
  return file.ok ? file.json() : null
}

/** Meta's own page to try a form, open to anyone with the link for 30 days. */
export async function getFlowPreview(args: { flowId: string; accessToken: string }): Promise<string> {
  const response = await fetch(`${META_API_BASE}/${args.flowId}?fields=preview.invalidate(false)`, { headers: { Authorization: `Bearer ${args.accessToken}` } })
  if (!response.ok) await throwMetaError(response, 'Aperçu indisponible')
  const { preview } = await response.json()
  if (!preview?.preview_url) throw new Error('Aperçu indisponible')
  return preview.preview_url
}

/** Where WhatsApp asks for a form's live data */
export async function setFlowEndpoint(args: { flowId: string; accessToken: string; endpointUri: string; applicationId?: string }) {
  const response = await fetch(`${META_API_BASE}/${args.flowId}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${args.accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint_uri: args.endpointUri, ...(args.applicationId && { application_id: args.applicationId }) }),
  })
  if (!response.ok) await throwMetaError(response, 'Meta refuse l’adresse des données')
}

/** Public key used to encrypt what a number's forms ask us */
export async function uploadFlowKey(args: { phoneNumberId: string; accessToken: string; publicKey: string }) {
  const response = await fetch(`${META_API_BASE}/${args.phoneNumberId}/whatsapp_business_encryption`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${args.accessToken}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ business_public_key: args.publicKey }),
  })
  if (!response.ok) await throwMetaError(response, 'Meta refuse la clé de chiffrement')
}

export const VALID_META_FLOW_CATEGORIES = [
  'SIGN_UP',
  'SIGN_IN',
  'APPOINTMENT_BOOKING',
  'LEAD_GENERATION',
  'CONTACT_US',
  'CUSTOMER_SUPPORT',
  'SURVEY',
  'OTHER',
] as const

/**
 * Recursively strip properties not permitted by Meta Flow JSON schema.
 * e.g., 'placeholder' is not allowed on TextInput/TextArea in Meta Flows schema;
 * convert it to 'helper-text' if helper-text is not already present, and delete 'placeholder'.
 */
export function sanitizeMetaFlowJson(jsonObj: any): any {
  if (!jsonObj || typeof jsonObj !== 'object') return jsonObj

  if (Array.isArray(jsonObj)) {
    return jsonObj.map(sanitizeMetaFlowJson)
  }

  const result: Record<string, any> = {}
  for (const [key, value] of Object.entries(jsonObj)) {
    if (key === '_ui_meta' || key === '_whatooz_visual_state') continue

    if (key === 'placeholder') {
      // In Meta Flows, TextInput and TextArea do not accept 'placeholder'.
      // If 'helper-text' doesn't exist on this object, map it to 'helper-text'.
      if (!('helper-text' in jsonObj) && typeof value === 'string' && value.trim()) {
        result['helper-text'] = value.trim()
      }
      // Omit 'placeholder'
      continue
    }

    if (key === 'data_source') {
      result['data-source'] = sanitizeMetaFlowJson(value)
      continue
    }

    result[key] = sanitizeMetaFlowJson(value)
  }

  // Normalize component types to match strict Meta schema
  if (result.type === 'RadioButtons' || result.type === 'Radio') {
    result.type = 'RadioButtonsGroup'
  }

  // Ensure selection components have compliant data-source array
  if (['RadioButtonsGroup', 'CheckboxGroup', 'Dropdown'].includes(result.type)) {
    if (!result['data-source'] && result.options) {
      result['data-source'] = sanitizeMetaFlowJson(result.options)
      delete result.options
    }
  }

  // Second pass on top-level Flow JSON: ensure navigate actions have matching fields in the target screen's data model
  if (result.screens && Array.isArray(result.screens)) {
    const screensList = result.screens as any[]
    screensList.forEach((screen) => {
      const findNavigateActions = (node: any) => {
        if (!node || typeof node !== 'object') return
        const action = node['on-click-action']
        if (action && action.name === 'navigate') {
          const targetScreenName = action.next?.name
          const payload = action.payload
          if (targetScreenName && payload && typeof payload === 'object') {
            const targetScreen = screensList.find((s) => s.id === targetScreenName)
            if (targetScreen) {
              if (!targetScreen.data || typeof targetScreen.data !== 'object' || Array.isArray(targetScreen.data)) {
                targetScreen.data = {}
              }
              for (const payloadKey of Object.keys(payload)) {
                if (!(payloadKey in targetScreen.data)) {
                  targetScreen.data[payloadKey] = {
                    type: 'string',
                    __example__: 'valeur',
                  }
                }
              }
            }
          }
        }
        if (Array.isArray(node.children)) {
          node.children.forEach(findNavigateActions)
        }
      }

      if (screen.layout) {
        findNavigateActions(screen.layout)
      }
    })
  }

  return result
}

/**
 * Create a new Flow on Meta.
 */
export async function createWabaFlow(args: {
  wabaId: string
  accessToken: string
  name: string
  categories?: string[]
  flowJson?: Record<string, unknown> | string
  publish?: boolean
}): Promise<{ id: string; validation_errors?: any[] }> {
  const { wabaId, accessToken, name, categories = ['OTHER'], flowJson } = args
  const url = `${META_API_BASE}/${wabaId}/flows`

  // Ensure all categories are strictly recognized by Meta
  const sanitizedCategories = (categories && categories.length > 0 ? categories : ['OTHER'])
    .map((cat) => {
      const upper = String(cat).trim().toUpperCase()
      return VALID_META_FLOW_CATEGORIES.includes(upper as any) ? upper : 'OTHER'
    })
    // Deduplicate
    .filter((value, index, self) => self.indexOf(value) === index)

  const payload: Record<string, unknown> = {
    name,
    categories: sanitizedCategories.length > 0 ? sanitizedCategories : ['OTHER'],
  }

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  })
  
  if (!response.ok) {
    await throwMetaError(response, 'Échec de la création du Flow sur Meta')
  }
  
  const data = await response.json()
  
  // Now upload the JSON asset if provided
  if (flowJson && data.id) {
    const parsedFlowJson: Record<string, unknown> = typeof flowJson === 'string' ? JSON.parse(flowJson) : flowJson
    const uploadResult = await updateWabaFlowJson({
      flowId: data.id,
      accessToken,
      flowJson: parsedFlowJson,
    })
    
    if (uploadResult.validation_errors && uploadResult.validation_errors.length > 0) {
       data.validation_errors = uploadResult.validation_errors
    }
  }

  if (data.validation_errors && Array.isArray(data.validation_errors) && data.validation_errors.length > 0) {
    console.error('[Meta validation_errors]', JSON.stringify(data.validation_errors, null, 2))
    const errorDetails = data.validation_errors
      .map((e: any) => {
        const parts: string[] = []
        if (e.error) parts.push(e.error)
        if (e.message) parts.push(e.message)
        if (e.propertyName) parts.push(`propriété: "${e.propertyName}"`)
        if (e.errorPath) parts.push(`chemin: "${e.errorPath}"`)
        if (e.pointers && Array.isArray(e.pointers)) {
          const paths = e.pointers.map((p: any) => p.path || JSON.stringify(p)).filter(Boolean)
          if (paths.length > 0) parts.push(`chemin: ${paths.join(', ')}`)
        }
        return parts.length > 0 ? parts.join(' — ') : JSON.stringify(e)
      })
      .join('; ')
    throw new Error(`Erreur de validation du schéma Flow par Meta : ${errorDetails}`)
  }
  return data
}

/**
 * Upload flow.json assets specification to Meta.
 */
export async function updateWabaFlowJson(args: {
  flowId: string
  accessToken: string
  flowJson: Record<string, unknown>
}): Promise<{ success: boolean; validation_errors?: any[] }> {
  const { flowId, accessToken, flowJson } = args
  const url = `${META_API_BASE}/${flowId}/assets`

  let cleanJson: any
  try {
    cleanJson = typeof flowJson === 'string' ? JSON.parse(flowJson) : JSON.parse(JSON.stringify(flowJson))
    // Keys starting with "_" are ours (editor state): Meta rejects unknown properties
    for (const key of Object.keys(cleanJson ?? {})) if (key.startsWith('_')) delete cleanJson[key]
  } catch {
    cleanJson = flowJson
  }
  cleanJson = sanitizeMetaFlowJson(cleanJson)

  const formData = new FormData()
  const jsonString = typeof cleanJson === 'string' ? cleanJson : JSON.stringify(cleanJson)
  const blob = new Blob([jsonString], { type: 'application/json' })
  formData.append('file', blob, 'flow.json')
  formData.append('name', 'flow.json')
  formData.append('asset_type', 'FLOW_JSON')

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
    body: formData,
  })

  if (!response.ok) {
    await throwMetaError(response, 'Échec du téléversement du JSON du Flow sur Meta')
  }

  const data = await response.json()
  if (data.validation_errors && Array.isArray(data.validation_errors) && data.validation_errors.length > 0) {
    console.error('[Meta validation_errors in updateWabaFlowJson]', JSON.stringify(data.validation_errors, null, 2))
    const errorDetails = data.validation_errors
      .map((e: any) => {
        const parts: string[] = []
        if (e.error) parts.push(e.error)
        if (e.message) parts.push(e.message)
        if (e.propertyName) parts.push(`propriété: "${e.propertyName}"`)
        if (e.errorPath) parts.push(`chemin: "${e.errorPath}"`)
        if (e.pointers && Array.isArray(e.pointers)) {
          const paths = e.pointers.map((p: any) => p.path || JSON.stringify(p)).filter(Boolean)
          if (paths.length > 0) parts.push(`chemin: ${paths.join(', ')}`)
        }
        return parts.length > 0 ? parts.join(' — ') : JSON.stringify(e)
      })
      .join('; ')
    throw new Error(`Erreur de validation du schéma Flow par Meta : ${errorDetails}`)
  }

  return data
}

/**
 * Publish a Flow on Meta.
 */
export async function publishWabaFlow(args: {
  flowId: string
  accessToken: string
}): Promise<{ success: boolean }> {
  const { flowId, accessToken } = args
  const url = `${META_API_BASE}/${flowId}/publish`
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  })
  if (!response.ok) {
    await throwMetaError(response, 'Échec de la publication du Flow sur Meta')
  }
  return response.json()
}

/**
 * Delete or deprecate a Flow on Meta.
 */
export async function deleteWabaFlow(args: {
  flowId: string
  accessToken: string
}): Promise<{ success: boolean }> {
  const { flowId, accessToken } = args
  const url = `${META_API_BASE}/${flowId}`
  let response = await fetch(url, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  })
  
  if (!response.ok) {
    const errorData = await response.clone().json().catch(() => null)
    
    // If the flow is PUBLISHED, it cannot be deleted directly. It must be deprecated first.
    // Error code 100 or specific message indicates this.
    if (errorData?.error?.code === 100 || errorData?.error?.message?.toLowerCase().includes('deprecate')) {
      const deprecateUrl = `${META_API_BASE}/${flowId}/deprecate`
      const deprecateRes = await fetch(deprecateUrl, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      
      if (deprecateRes.ok) {
        // Try deleting again
        response = await fetch(url, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${accessToken}` },
        })
      }
    }
    
    if (!response.ok) {
      await throwMetaError(response, 'Échec de la suppression du Flow sur Meta')
    }
  }
  return response.json()
}

export interface SendFlowMessageArgs {
  phoneNumberId: string
  accessToken: string
  to: string
  flowId: string
  flowCta: string
  bodyText: string
  headerText?: string
  headerImageUrl?: string
  footerText?: string
  screen?: string
  flowToken?: string
  flowActionPayload?: Record<string, unknown>
  /** The first page waits for live data: WhatsApp asks for it on opening */
  exchange?: boolean
  mode?: 'draft' | 'published'
  contextMessageId?: string
}

/**
 * Send an interactive WhatsApp Flow message.
 */
export async function sendFlowMessage(args: SendFlowMessageArgs): Promise<MetaSendResult> {
  const {
    phoneNumberId,
    accessToken,
    to,
    flowId,
    flowCta,
    bodyText,
    headerText,
    headerImageUrl,
    footerText,
    screen = 'INIT',
    flowToken = `flow_${Date.now()}`,
    flowActionPayload,
    exchange,
    mode,
    contextMessageId,
  } = args

  if (!flowId || !/^\d+$/.test(flowId)) {
    throw new Error(`ID de Flow WhatsApp invalide ("${flowId}"). Un identifiant numérique fourni par Meta est requis pour l'envoi.`)
  }

  const createPayload = (targetScreen: string, targetMode?: 'draft' | 'published') => {
    const interactive: Record<string, unknown> = {
      type: 'flow',
      body: { text: bodyText },
      action: {
        name: 'flow',
        parameters: {
          flow_message_version: '3',
          flow_token: flowToken,
          flow_id: flowId,
          flow_cta: flowCta,
          ...(exchange
            ? { flow_action: 'data_exchange' }
            : { flow_action: 'navigate', flow_action_payload: { screen: targetScreen, ...flowActionPayload } }),
          ...(targetMode ? { mode: targetMode } : mode ? { mode } : {}),
        },
      },
    }

    if (headerImageUrl) {
      interactive.header = {
        type: 'image',
        image: { link: headerImageUrl },
      }
    } else if (headerText) {
      interactive.header = { type: 'text', text: headerText }
    }
    if (footerText) {
      interactive.footer = { text: footerText }
    }

    return JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      ...recipientOf(to),
      ...(contextMessageId ? { context: { message_id: contextMessageId } } : {}),
      type: 'interactive',
      interactive,
    })
  }

  const url = `${META_API_BASE}/${phoneNumberId}/messages`
  let response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: createPayload(screen),
  })

  if (!response.ok) {
    try {
      const errorJson = await response.clone().json()
      const errorStr = JSON.stringify(errorJson)

      // 1. Check if Meta specifies the exact allowed screen (e.g. "Allowed screen name is: QUESTION_ONE")
      const match = errorStr.match(/Allowed screen name is:\s*([A-Za-z0-9_]+)/i)
      if (match && match[1] && match[1] !== screen) {
        console.log(`[sendFlowMessage] Auto-recovering: Meta requires screen "${match[1]}" (was "${screen}"). Retrying...`)
        response = await fetch(url, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: createPayload(match[1]),
        })
      } else if (!mode && (errorStr.toLowerCase().includes('draft') || errorStr.toLowerCase().includes('mode'))) {
        // 2. Check if Meta requires mode: 'draft' because the flow is in draft status
        console.log(`[sendFlowMessage] Auto-recovering: Retrying flow with mode: "draft"...`)
        response = await fetch(url, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: createPayload(screen, 'draft'),
        })
      }
    } catch {
      // Proceed to throwMetaError
    }
  }

  if (!response.ok) {
    await throwMetaError(response, 'Échec de l’envoi du WhatsApp Flow')
  }

  const data = await response.json()
  return { messageId: data.messages?.[0]?.id ?? '' }
}


// ============================================================
// Commerce Messages (Products & Catalogs)
// ============================================================

export async function sendProductMessage(args: {
  phoneNumberId: string
  accessToken: string
  to: string
  catalogId: string
  productRetailerId: string
  bodyText?: string
  footerText?: string
  contextMessageId?: string
}): Promise<MetaSendResult> {
  const { phoneNumberId, accessToken, to, catalogId, productRetailerId, bodyText, footerText, contextMessageId } = args
  const url = `${META_API_BASE}/${phoneNumberId}/messages`

  const interactive: any = {
    type: 'product',
    action: {
      catalog_id: catalogId,
      product_retailer_id: productRetailerId,
    },
  }
  if (bodyText) interactive.body = { text: bodyText }
  if (footerText) interactive.footer = { text: footerText }

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      ...recipientOf(to),
      ...(contextMessageId ? { context: { message_id: contextMessageId } } : {}),
      type: 'interactive',
      interactive,
    }),
  })
  if (!response.ok) {
    await throwMetaError(response, 'Failed to send product message')
  }
  const data = await response.json()
  return { messageId: data.messages?.[0]?.id ?? '' }
}

export interface MetaProductSection {
  title: string
  product_items: Array<{ product_retailer_id: string }>
}

export async function sendProductListMessage(args: {
  phoneNumberId: string
  accessToken: string
  to: string
  catalogId: string
  sections: MetaProductSection[]
  headerText: string
  bodyText: string
  footerText?: string
}): Promise<MetaSendResult> {
  const { phoneNumberId, accessToken, to, catalogId, sections, headerText, bodyText, footerText } = args
  const url = `${META_API_BASE}/${phoneNumberId}/messages`

  const interactive: any = {
    type: 'product_list',
    header: { type: 'text', text: headerText },
    body: { text: bodyText },
    action: {
      catalog_id: catalogId,
      sections,
    },
  }
  if (footerText) interactive.footer = { text: footerText }

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      ...recipientOf(to),
      type: 'interactive',
      interactive,
    }),
  })
  if (!response.ok) {
    await throwMetaError(response, 'Failed to send product list message')
  }
  const data = await response.json()
  return { messageId: data.messages?.[0]?.id ?? '' }
}

export async function sendCatalogMessage(args: {
  phoneNumberId: string
  accessToken: string
  to: string
  bodyText: string
  thumbnailProductRetailerId?: string
  footerText?: string
}): Promise<MetaSendResult> {
  const { phoneNumberId, accessToken, to, bodyText, thumbnailProductRetailerId, footerText } = args
  const url = `${META_API_BASE}/${phoneNumberId}/messages`

  const interactive: any = {
    type: 'catalog_message',
    body: { text: bodyText },
    action: {
      name: 'catalog_message',
    },
  }
  if (thumbnailProductRetailerId) {
    interactive.action.parameters = {
      thumbnail_product_retailer_id: thumbnailProductRetailerId,
    }
  }
  if (footerText) interactive.footer = { text: footerText }

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      ...recipientOf(to),
      type: 'interactive',
      interactive,
    }),
  })
  if (!response.ok) {
    await throwMetaError(response, 'Failed to send catalog message')
  }
  const data = await response.json()
  return { messageId: data.messages?.[0]?.id ?? '' }
}

/** Two to ten products of one catalog, side by side. */
export async function sendProductCarousel(args: {
  phoneNumberId: string
  accessToken: string
  to: string
  catalogId: string
  retailerIds: string[]
  bodyText: string
}): Promise<MetaSendResult> {
  return sendInteractive(args, {
    type: 'carousel',
    body: { text: args.bodyText.slice(0, 1024) },
    action: {
      cards: args.retailerIds.slice(0, 10).map((id, card_index) => ({
        card_index,
        type: 'product',
        action: { product_retailer_id: id, catalog_id: args.catalogId },
      })),
    },
  })
}

/** Is the catalog on the number's profile, and can customers fill a cart? Meta's defaults: hidden, with a cart. */
export async function getStorefront(args: { phoneNumberId: string; accessToken: string }): Promise<{ visible: boolean; cart: boolean }> {
  const response = await fetch(`${META_API_BASE}/${args.phoneNumberId}/whatsapp_commerce_settings`, { headers: { Authorization: `Bearer ${args.accessToken}` } })
  if (!response.ok) await throwMetaError(response, 'Meta refuse de lire ces réglages')
  const settings = (await response.json()).data?.[0]
  return { visible: settings?.is_catalog_visible ?? false, cart: settings?.is_cart_enabled ?? true }
}

export async function setStorefront(args: { phoneNumberId: string; accessToken: string; visible?: boolean; cart?: boolean }): Promise<void> {
  const query = new URLSearchParams()
  if (args.visible !== undefined) query.set('is_catalog_visible', String(args.visible))
  if (args.cart !== undefined) query.set('is_cart_enabled', String(args.cart))
  const response = await fetch(`${META_API_BASE}/${args.phoneNumberId}/whatsapp_commerce_settings?${query}`, { method: 'POST', headers: { Authorization: `Bearer ${args.accessToken}` } })
  if (!response.ok) await throwMetaError(response, 'Meta refuse ce réglage')
}

/** A question answered with one tap: buttons up to three choices, a list up to ten. */
export async function sendChoices(args: { phoneNumberId: string; accessToken: string; to: string; bodyText: string; button?: string; choices: { id: string; label: string }[] }): Promise<MetaSendResult> {
  const body = { text: args.bodyText.slice(0, 1024) }
  const rows = args.choices.slice(0, 10).map((c) => ({ id: c.id, title: c.label.slice(0, 20) }))
  return sendInteractive(
    args,
    rows.length <= 3
      ? { type: 'button', body, action: { buttons: rows.map((reply) => ({ type: 'reply', reply })) } }
      : { type: 'list', body, action: { button: (args.button || 'Choisir').slice(0, 20), sections: [{ title: 'Choix', rows }] } }
  )
}

/** Asks for the number of someone who hides it: one tap shares it. */
export async function sendContactRequest(args: { phoneNumberId: string; accessToken: string; to: string; bodyText: string }): Promise<MetaSendResult> {
  return sendInteractive(args, { type: 'request_contact_info', body: { text: args.bodyText }, action: { name: 'request_contact_info' } })
}

async function sendInteractive(args: { phoneNumberId: string; accessToken: string; to: string }, interactive: Record<string, unknown>): Promise<MetaSendResult> {
  const response = await fetch(`${META_API_BASE}/${args.phoneNumberId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${args.accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', ...recipientOf(args.to), type: 'interactive', interactive }),
  })
  if (!response.ok) await throwMetaError(response, 'Meta refuse ce message')
  const data = await response.json()
  return { messageId: data.messages?.[0]?.id ?? '' }
}
