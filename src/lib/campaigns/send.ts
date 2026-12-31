import { supabaseAdmin } from '@/lib/supabase/admin'
import { addressOf, plural } from '@/lib/format'
import { tell } from '@/lib/push/send'
import { getSubscriptionState } from '@/lib/quota'
import { decrypt } from '@/lib/whatsapp/encryption'
import { getWhatsAppConfig } from '@/lib/whatsapp/config-resolver'
import { sendTemplateMessage, listTemplates } from '@/lib/whatsapp/meta-api'
import { buildTemplateComponents, hasExpiredMedia, hasLentMedia, renderTemplate } from '@/lib/templates/fill'
import { componentsOf } from '@/lib/templates/compiler'
import { withOwnMedia } from '@/lib/templates/media'

export interface DispatchResult {
  campaignId: string
  name: string
  status: 'completed' | 'failed' | 'sending'
  sentCount: number
  failedCount: number
  error?: string
}

type Recipient = { id: string; name: string | null; phone: string }

const PAGE = 1000
const PARALLEL = 8
/** Stops before the serverless limit; the scheduler resumes the remaining contacts. */
const TIME_BUDGET_MS = 45_000
/** Contacts from which the start is worth announcing too */
const LONG_RUN = 200

/** Everyone targeted by a campaign, minus the people who asked not to receive campaigns. */
export async function resolveRecipients(campaign: {
  organization_id: string
  target_type?: string | null
  target_tags?: string[] | null
  target_contacts?: string[] | null
}): Promise<Recipient[]> {
  const byPhone = new Map<string, Recipient>()
  const ids = campaign.target_contacts ?? []
  const byTag = !ids.length && campaign.target_type === 'tags'
  if (byTag && !campaign.target_tags?.length) return []
  if (!ids.length && campaign.target_type === 'contacts') return []

  const add = (rows: Recipient[] | null) => {
    for (const c of rows ?? []) {
      const phone = addressOf(c.phone)
      if (phone && !byPhone.has(phone)) byPhone.set(phone, { id: c.id, name: c.name, phone })
    }
  }

  if (ids.length) {
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await supabaseAdmin
        .from('contacts')
        .select('id, name, phone')
        .eq('organization_id', campaign.organization_id)
        .eq('marketing_opt_out', false)
        .in('id', ids.slice(i, i + 200))
      if (error) throw error
      add(data)
    }
    return [...byPhone.values()]
  }

  for (let from = 0; ; from += PAGE) {
    let query = supabaseAdmin
      .from('contacts')
      .select(byTag ? 'id, name, phone, contact_tags!inner(tag_id)' : 'id, name, phone')
      .eq('organization_id', campaign.organization_id)
      .eq('marketing_opt_out', false)
      .order('id')
      .range(from, from + PAGE - 1)
    if (byTag) query = query.in('contact_tags.tag_id', campaign.target_tags!)
    const { data, error } = await query
    if (error) throw error
    add(data as unknown as Recipient[])
    if ((data?.length ?? 0) < PAGE) return [...byPhone.values()]
  }
}

/** Meta's description of a template: from our copy first, from Meta otherwise. */
export async function resolveTemplate(organizationId: string, payload: any, wabaId: string | null, accessToken: string) {
  const name = payload.templateName || payload.templateId
  let language = payload.templateLanguage || payload.languageCode
  let components: any[] = Array.isArray(payload.templateComponents) ? payload.templateComponents : []
  if (!language || !components.length) {
    const { data } = await supabaseAdmin.from('whatsapp_templates').select('id, language, compiled_payload, definition_json').eq('organization_id', organizationId).eq('name', name)
    const row = data?.find((t) => t.language === language) ?? data?.[0]
    language ||= row?.language
    if (!components.length && row) {
      components = componentsOf(row)
      if (hasLentMedia(components)) {
        let approved: any[] = Array.isArray(row.compiled_payload) ? row.compiled_payload : (row.compiled_payload?.components ?? [])
        if (wabaId && hasExpiredMedia(components)) {
          const fresh: any = (await listTemplates({ wabaId, accessToken }).catch(() => [])).find((t: any) => t.name === name && t.language === row.language)
          if (fresh?.components?.length) approved = fresh.components
        }
        approved = await withOwnMedia(organizationId, approved)
        components = componentsOf({ ...row, compiled_payload: approved })
        await supabaseAdmin.from('whatsapp_templates').update({ compiled_payload: approved }).eq('id', row.id)
      }
    }
  }
  if (!components.length && wabaId) {
    const found: any = (await listTemplates({ wabaId, accessToken }).catch(() => [])).find((t: any) => t.name === name)
    components = await withOwnMedia(organizationId, found?.components ?? [])
    language ||= found?.language
  }
  return { name, language: language || 'fr', components }
}

async function conversationFor(organizationId: string, phoneNumberId: string, contact: Recipient, preview: string) {
  const patch = { last_message_text: preview, last_message_at: new Date().toISOString() }
  const { data: rows } = await supabaseAdmin
    .from('conversations')
    .select('id')
    .eq('organization_id', organizationId)
    .eq('contact_phone', contact.phone)
    .or(`phone_number_id.eq.${phoneNumberId},phone_number_id.is.null`)
    .order('updated_at', { ascending: false })
    .limit(1)
  if (rows?.[0]) {
    await supabaseAdmin.from('conversations').update(patch).eq('id', rows[0].id)
    return rows[0].id as string
  }
  const { data: created } = await supabaseAdmin
    .from('conversations')
    .insert({
      ...patch,
      organization_id: organizationId,
      contact_id: contact.id,
      contact_phone: contact.phone,
      contact_name: contact.name || contact.phone,
      phone_number_id: phoneNumberId,
      status: 'open',
    })
    .select('id')
    .single()
  return created?.id as string | undefined
}

async function finish(id: string, patch: Record<string, unknown>) {
  await supabaseAdmin.from('broadcast_campaigns').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id)
}

/**
 * Sends a campaign. Only one sender can hold it, and contacts already reached during
 * this run are skipped, so an interrupted campaign resumes without sending twice.
 */
export async function executeCampaign(campaignId: string, { resume = false } = {}): Promise<DispatchResult> {
  const started = Date.now()
  const { data: claimed, error: claimError } = await supabaseAdmin.rpc('claim_campaign', { p_id: campaignId, p_new_run: !resume })
  if (claimError) throw claimError
  const campaign = claimed?.[0]
  if (!campaign) throw new Error('Cette campagne est déjà en cours d’envoi')

  const organizationId = campaign.organization_id as string
  const payload = campaign.message_payload ?? {}
  const recurring = payload.scheduling?.mode === 'recurring'
  const result = (status: DispatchResult['status'], sentCount: number, failedCount: number, error?: string) => ({
    campaignId,
    name: campaign.name as string,
    status,
    sentCount,
    failedCount,
    error,
  })
  const announce = (title: string, body: string) =>
    tell(organizationId, 'campaign', { title, body, url: '/dashboard/campaigns', tag: `campaign-${campaignId}` })
  const abort = async (error: string) => {
    await finish(campaignId, { status: 'failed', error_message: error })
    await announce('Diffusion non envoyée', `« ${campaign.name} » : ${error}`)
    return result('failed', 0, 0, error)
  }

  if ((await getSubscriptionState(organizationId)).locked) {
    return abort('Abonnement inactif : choisissez un forfait pour envoyer des campagnes.')
  }
  const config: any = await getWhatsAppConfig({ organizationId, phoneNumberId: payload.phoneNumberId })
  if (!config?.access_token_encrypted || !config.phone_number_id) return abort('Aucun numéro WhatsApp connecté.')

  const everyone = await resolveRecipients(campaign)
  if (!everyone.length) return abort('Aucun destinataire : la liste est vide ou tous les contacts sont désabonnés.')

  // Contacts already handled during this run
  const done = new Map<string, boolean>()
  for (let from = 0; ; from += PAGE) {
    const { data } = await supabaseAdmin
      .from('messages')
      .select('status, conversations!inner(contact_phone)')
      .eq('campaign_id', campaignId)
      .gte('created_at', campaign.run_started_at)
      .order('id')
      .range(from, from + PAGE - 1)
    for (const m of (data ?? []) as any[]) done.set(addressOf(m.conversations.contact_phone), m.status !== 'failed')
    if ((data?.length ?? 0) < PAGE) break
  }
  const recipients = everyone.filter((c) => !done.has(c.phone))

  await finish(campaignId, { stats: { total: everyone.length, sent: 0, failed: 0 } })

  const accessToken = decrypt(config.access_token_encrypted)
  const template = await resolveTemplate(organizationId, payload, config.waba_id, accessToken)
  const { data: org } = await supabaseAdmin.from('organizations').select('name').eq('id', organizationId).maybeSingle()
  const mapping = payload.templateVariablesMapping || payload.variableMappings || {}

  let sent = [...done.values()].filter(Boolean).length
  let failed = done.size - sent
  let lastError = ''

  try {
    // A missing image or document would fail for everyone: say it once, before sending
    buildTemplateComponents(template.components, mapping, everyone[0], org?.name || '')
  } catch (e: any) {
    return abort(e.message)
  }

  // A short one is finished in a moment: its result is enough
  if (!resume && recipients.length > LONG_RUN) await announce('Diffusion en cours', `« ${campaign.name} » part vers ${plural(everyone.length, 'contact')}.`)

  const deliver = async (contact: Recipient) => {
    const components = buildTemplateComponents(template.components, mapping, contact, org?.name || '')
    const text = renderTemplate(template.components, components, `Modèle ${template.name}`)
    const send = (languageCode: string) =>
      sendTemplateMessage({
        phoneNumberId: config.phone_number_id,
        accessToken,
        to: contact.phone,
        templateName: template.name,
        languageCode,
        components,
      })
    let wamid: string | null = null
    let error: string | null = null
    try {
      try {
        wamid = (await send(template.language)).messageId
      } catch (e: any) {
        if (!String(e?.message).includes('132001')) throw e // 132001: template not found in this language
        const other = template.language.includes('_') ? template.language.split('_')[0] : `${template.language}_FR`
        wamid = (await send(other)).messageId
        template.language = other
      }
      sent++
    } catch (e: any) {
      failed++
      error = lastError = e?.message || 'Refus de Meta'
    }
    const conversationId = await conversationFor(organizationId, config.phone_number_id, contact, text.slice(0, 200))
    if (!conversationId) return
    await supabaseAdmin.from('messages').insert({
      conversation_id: conversationId,
      organization_id: organizationId,
      campaign_id: campaignId,
      sent_by: 'campaign',
      phone_number_id: config.phone_number_id,
      direction: 'outbound',
      message_type: 'template',
      content_text: text,
      status: error ? 'failed' : 'sent',
      error_message: error,
      wamid,
    })
  }

  for (let i = 0; i < recipients.length; i += PARALLEL) {
    if (Date.now() - started > TIME_BUDGET_MS) {
      // Hand over: an old heartbeat lets the scheduler resume right away
      await supabaseAdmin
        .from('broadcast_campaigns')
        .update({ stats: { total: everyone.length, sent, failed }, updated_at: new Date(Date.now() - 4 * 60_000).toISOString() })
        .eq('id', campaignId)
      return result('sending', sent, failed)
    }
    await Promise.all(recipients.slice(i, i + PARALLEL).map((c) => deliver(c).catch((e) => console.error('[Campaign] not recorded', e))))
    if (i % (PARALLEL * 5) === 0) await finish(campaignId, { stats: { total: everyone.length, sent, failed } }) // heartbeat
  }

  const allFailed = sent === 0 && failed > 0
  await finish(campaignId, {
    status: recurring ? 'scheduled' : allFailed ? 'failed' : 'completed',
    stats: { total: everyone.length, sent, failed },
    error_message: failed ? lastError : null,
  })
  await (allFailed
    ? announce('Diffusion non envoyée', `« ${campaign.name} » : ${lastError}`)
    : announce('Diffusion envoyée', `« ${campaign.name} » : ${plural(sent, 'message')}${failed ? `, ${plural(failed, 'échec')}` : ''}.`))
  return result(allFailed ? 'failed' : 'completed', sent, failed, lastError || undefined)
}
