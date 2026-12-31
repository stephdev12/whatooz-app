import { isOwnFile } from '@/lib/files'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { requireOrgMember } from '@/lib/auth/guard'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { addressOf } from '@/lib/format'
import { getSubscriptionState } from '@/lib/quota'
import { HUMAN_TAKEOVER_MS } from '@/lib/ai/settings'
import { resolveTemplate } from '@/lib/campaigns/send'
import { buildTemplateComponents, missingFields, renderTemplate, type Filling } from '@/lib/templates/fill'
import { getWhatsAppConfig } from '@/lib/whatsapp/config-resolver'
import { decrypt } from '@/lib/whatsapp/encryption'
import { recordOutbound } from '@/lib/whatsapp/outbound'
import { ASK_NUMBER } from '@/lib/whatsapp/texts'
import { sendContactRequest, sendFlowMessage, sendMediaMessage, sendProductMessage, sendTemplateMessage, sendTextMessage } from '@/lib/whatsapp/meta-api'
import { openingOf } from '@/lib/whatsapp/flows/code'

export const dynamic = 'force-dynamic'

const Body = z
  .object({
    /** An existing conversation, or the number to write to */
    conversationId: z.string().uuid().nullish(),
    to: z.string().transform(addressOf).nullish(),
    phoneNumberId: z.string().max(40).nullish(),
    replyToMessageId: z.string().uuid().nullish(),
  })
  .and(
    z.discriminatedUnion('type', [
      z.object({ type: z.literal('text'), text: z.string().trim().min(1, 'Message vide').max(4096) }),
      z.object({ type: z.literal('template'), templateName: z.string().min(1), languageCode: z.string().optional(), variables: z.record(z.string(), z.any()).default({}) }),
      z.object({ type: z.literal('flow'), flowId: z.string().uuid(), text: z.string().max(1024).optional() }),
      z.object({
        type: z.enum(['image', 'video', 'document', 'audio']),
        mediaId: z.string().regex(/^\d+$/).optional(),
        /** A file of this workspace in our storage */
        mediaUrl: z.string().url().optional(),
        caption: z.string().trim().max(1024).optional(),
        filename: z.string().max(240).optional(),
      }),
      z.object({ type: z.literal('contact_request') }),
      z.object({ type: z.literal('product'), productId: z.string().uuid(), text: z.string().max(1024).optional() }),
    ])
  )

const refuse = (error: string, status = 400) => NextResponse.json({ error }, { status })

/** Sends one message from the inbox and saves it in the conversation. */
export async function POST(request: Request) {
  const g = await requireOrgMember(request, { minRole: 'AGENT' })
  if (!g.ok) return g.response
  const organizationId = g.ctx.orgId
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? 'Message invalide')
  const body = parsed.data

  if ((await getSubscriptionState(organizationId)).locked) {
    return NextResponse.json({ error: 'Votre essai est terminé. Choisissez un forfait pour envoyer des messages.', code: 'subscription_inactive' }, { status: 402 })
  }

  let conversation: { id: string; contact_phone: string; contact_name: string | null; phone_number_id: string | null } | null = null
  if (body.conversationId) {
    const { data } = await supabaseAdmin
      .from('conversations')
      .select('id, contact_phone, contact_name, phone_number_id')
      .eq('id', body.conversationId)
      .eq('organization_id', organizationId)
      .maybeSingle()
    if (!data) return refuse('Conversation introuvable', 404)
    conversation = data
  }
  const to = conversation?.contact_phone ?? body.to
  if (!to || to.length < 8) return refuse('Numéro invalide. Écrivez-le avec l’indicatif du pays.')

  const config: any = await getWhatsAppConfig({ organizationId, phoneNumberId: body.phoneNumberId ?? conversation?.phone_number_id })
  if (!config?.access_token_encrypted || !config.phone_number_id) return refuse('Aucun numéro WhatsApp connecté. Reliez-en un dans les réglages.')
  const accessToken = decrypt(config.access_token_encrypted)
  const phoneNumberId = config.phone_number_id as string

  let quoted: { id: string; wamid: string; content_text: string; message_type: string } | null = null
  if (body.replyToMessageId) {
    const { data } = await supabaseAdmin
      .from('messages')
      .select('id, wamid, content_text, message_type')
      .eq('id', body.replyToMessageId)
      .eq('organization_id', organizationId)
      .maybeSingle()
    if (data?.wamid) quoted = data
  }
  const common = { phoneNumberId, accessToken, to, contextMessageId: quoted?.wamid }

  let sent: { messageId: string }
  let text: string
  let media: Record<string, unknown> = {}
  try {
    switch (body.type) {
      case 'text':
        text = body.text
        sent = await sendTextMessage({ ...common, text })
        break
      case 'contact_request':
        text = ASK_NUMBER
        sent = await sendContactRequest({ phoneNumberId, accessToken, to, bodyText: text })
        break
      case 'template': {
        const template = await resolveTemplate(organizationId, { templateName: body.templateName, templateLanguage: body.languageCode }, config.waba_id, accessToken)
        const filling = body.variables as Filling
        const missing = missingFields(template.components, filling)
        if (missing.length) return refuse(`À compléter : ${missing.map((f) => f.label).join(', ')}`)
        const { data: org } = await supabaseAdmin.from('organizations').select('name').eq('id', organizationId).maybeSingle()
        const components = buildTemplateComponents(template.components, filling, { name: conversation?.contact_name, phone: to }, org?.name || '')
        text = renderTemplate(template.components, components, `Modèle ${template.name}`)
        sent = await sendTemplateMessage({ phoneNumberId, accessToken, to, templateName: template.name, languageCode: template.language, components })
        break
      }
      case 'flow': {
        const { data: flow } = await supabaseAdmin.from('whatsapp_flows').select('*').eq('id', body.flowId).eq('organization_id', organizationId).maybeSingle()
        if (!flow) return refuse('Formulaire introuvable', 404)
        if (!/^\d+$/.test(flow.meta_flow_id ?? '')) return refuse('Publiez d’abord ce formulaire.')
        const meta = flow.flow_json?._ui_meta ?? {}
        text = body.text || meta.body_text || `Remplissez « ${flow.name} » en touchant le bouton.`
        sent = await sendFlowMessage({
          ...common,
          flowId: flow.meta_flow_id,
          flowToken: `${flow.meta_flow_id}_${Date.now()}`,
          flowCta: meta.flow_cta || 'Ouvrir',
          bodyText: text,
          headerText: meta.header_text || undefined,
          headerImageUrl: meta.header_image_url || undefined,
          footerText: meta.footer_text || undefined,
          ...openingOf(flow.flow_json),
          mode: flow.status === 'DRAFT' ? 'draft' : undefined,
        })
        break
      }
      case 'product': {
        const { data: product } = await supabaseAdmin
          .from('meta_catalog_products')
          .select('retailer_id, name, image_url, meta_catalogs(meta_catalog_id)')
          .eq('id', body.productId)
          .eq('organization_id', organizationId)
          .maybeSingle()
        const catalog = [product?.meta_catalogs].flat()[0] as { meta_catalog_id: string } | undefined
        if (!product || !catalog) return refuse('Produit introuvable', 404)
        text = product.name
        media = { media_url: product.image_url }
        sent = await sendProductMessage({ ...common, catalogId: catalog.meta_catalog_id, productRetailerId: product.retailer_id, bodyText: body.text })
        break
      }
      default:
        if (!body.mediaId && !isOwnFile(body.mediaUrl, organizationId)) return refuse('Fichier manquant')
        text = body.caption || (body.type === 'document' && body.filename) || `[${body.type}]`
        media = { media_url: body.mediaId ?? body.mediaUrl, media_caption: body.type === 'document' ? body.filename ?? null : body.caption ?? null }
        sent = await sendMediaMessage({
          ...common,
          mediaKind: body.type,
          mediaId: body.mediaId,
          mediaUrl: body.mediaUrl,
          caption: body.type === 'audio' ? undefined : body.caption,
          filename: body.filename,
        })
    }
  } catch (e) {
    return refuse(e instanceof Error ? e.message : 'Envoi refusé', 422)
  }

  const { message, conversationId } = await recordOutbound({
    organizationId,
    conversationId: conversation?.id,
    phoneNumberId,
    to,
    type: body.type,
    text,
    wamid: sent.messageId,
    extra: {
      ...media,
      reply_to_message_id: quoted?.id ?? null,
      context_wamid: quoted?.wamid ?? null,
      quoted_content: quoted ? { id: quoted.id, text: quoted.content_text, type: quoted.message_type } : null,
      sender_user_id: g.ctx.user.id,
    },
  })
  // A person answered: the assistant leaves them the conversation for a while
  await supabaseAdmin
    .from('conversations')
    .update({ assistant_paused_until: new Date(Date.now() + HUMAN_TAKEOVER_MS).toISOString() })
    .eq('id', conversationId)
  return NextResponse.json({ message, conversationId })
}
