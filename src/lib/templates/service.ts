import { supabaseAdmin } from '@/lib/supabase/admin'
import { createTemplate, deleteTemplate, editTemplate, listTemplates, uploadResumableMedia } from '@/lib/whatsapp/meta-api'
import { getWabaAccount, NotConnectedError } from '@/lib/whatsapp/account'
import { isOwnFile } from '@/lib/files'
import { compileTemplate } from './compiler'
import { validateTemplate } from './validator'
import { categoryOf, type TemplateDefinition, type TemplateRow } from './types'

export async function getTemplate(organizationId: string, id: string): Promise<TemplateRow | null> {
  const { data } = await supabaseAdmin.from('whatsapp_templates').select('*').eq('organization_id', organizationId).eq('id', id).maybeSingle()
  return data
}

/** Saves the work here. A template Meta already knows keeps being sent as approved until it is submitted again. */
export async function saveTemplateDraft(organizationId: string, template: TemplateDefinition, id?: string): Promise<TemplateRow> {
  const known = id ? await getTemplate(organizationId, id) : null
  if (id && !known) throw new Error('Modèle introuvable')
  if (known?.status === 'PENDING') throw new Error('Meta examine ce modèle : attendez sa réponse avant de le modifier.')
  // Meta does not let these change afterwards
  const fixed = known?.meta_template_id ? { name: known.name, language: known.language, ...(known.status === 'APPROVED' && { category: known.category }) } : {}
  const definition: TemplateDefinition = { ...template, category: categoryOf(template), ...fixed }
  // Our own notes (a title, the products chosen) change nothing for Meta
  if (known?.meta_template_id) definition.pending = known.definition_json?.pending || !known.definition_json || JSON.stringify(compileTemplate(definition)) !== JSON.stringify(compileTemplate(known.definition_json)) || undefined
  const row = {
    organization_id: organizationId,
    name: definition.name,
    category: definition.category,
    language: definition.language,
    definition_json: definition,
    updated_at: new Date().toISOString(),
  }
  for (let n = 1; ; n++) {
    const name = n > 1 && !id ? `${row.name}_${n}` : row.name
    const values = { ...row, name, definition_json: { ...definition, name } }
    const query = id
      ? supabaseAdmin.from('whatsapp_templates').update(values).eq('id', id).eq('organization_id', organizationId)
      : supabaseAdmin.from('whatsapp_templates').insert({ ...values, status: 'DRAFT' })
    const { data, error } = await query.select().single()
    if (data) return data
    if (error?.code !== '23505') throw new Error('Modèle non enregistré')
    if (id || n > 30) throw new Error('Un modèle porte déjà ce nom dans cette langue.')
  }
}

/** Gives Meta its own copy of each picture, video or document, for the review. */
async function withMedia(organizationId: string, t: TemplateDefinition, accessToken: string): Promise<TemplateDefinition> {
  const give = async <T extends { mediaUrl?: string; mediaHandle?: string; mediaFilename?: string }>(m: T): Promise<T> => {
    if (!m.mediaUrl) return m
    if (!isOwnFile(m.mediaUrl, organizationId)) throw new Error('Ajoutez à nouveau le fichier de ce modèle.')
    const appId = process.env.META_APP_ID
    if (!appId) throw new Error('Envoi de fichier à Meta indisponible : configuration du serveur incomplète.')
    const file = await fetch(m.mediaUrl, { signal: AbortSignal.timeout(20_000) })
    if (!file.ok) throw new Error('Ajoutez à nouveau le fichier de ce modèle.')
    const { handle } = await uploadResumableMedia({
      appId,
      accessToken,
      fileName: m.mediaFilename || m.mediaUrl.split('/').pop()!,
      mimeType: (file.headers.get('content-type') ?? 'image/jpeg').split(';')[0],
      bytes: new Uint8Array(await file.arrayBuffer()),
    })
    return { ...m, mediaHandle: handle }
  }
  const header = t.header && 'mediaUrl' in t.header ? await give(t.header) : t.header
  const cards = t.carousel?.cards.length ? await Promise.all(t.carousel.cards.map(async (c) => ({ ...c, media: await give(c.media) }))) : undefined
  return { ...t, header, ...(cards && { carousel: { type: 'MEDIA' as const, cards } }) }
}

/** Checks the template and sends it to Meta for approval, the first time or after a change. */
export async function submitTemplate(organizationId: string, id: string) {
  const row = await getTemplate(organizationId, id)
  if (!row?.definition_json) throw new Error('Modèle introuvable')
  if (row.status === 'PENDING') throw new Error('Meta examine déjà ce modèle.')
  const check = validateTemplate(row.definition_json)
  if (!check.valid) throw Object.assign(new Error(check.errors[0].message), { details: check.errors })

  const { accessToken, wabaId } = await getWabaAccount(organizationId)
  const template = await withMedia(organizationId, { ...row.definition_json, category: categoryOf(row.definition_json) }, accessToken)
  const compiled = compileTemplate(template)
  const change: Record<string, unknown> = { compiled_payload: compiled, rejection_reason: null, updated_at: new Date().toISOString(), definition_json: { ...template, pending: undefined } }
  if (row.meta_template_id) {
    await editTemplate({ accessToken, templateId: row.meta_template_id, components: compiled.components, ...(row.status !== 'APPROVED' && { category: template.category }) })
    Object.assign(change, { status: 'PENDING', meta_status: 'PENDING' })
  } else {
    const meta = await createTemplate({ wabaId, accessToken, name: template.name, language: template.language, category: template.category, components: compiled.components })
    Object.assign(change, { status: meta.status, meta_status: meta.status, meta_template_id: meta.id, category: meta.category ?? template.category })
  }
  const { data, error } = await supabaseAdmin.from('whatsapp_templates').update(change).eq('id', id).select().single()
  if (error) throw new Error('Modèle envoyé à Meta mais non mis à jour ici : actualisez la liste.')
  return data
}

export async function removeTemplate(organizationId: string, id: string) {
  const row = await getTemplate(organizationId, id)
  if (!row) return false
  if (row.meta_template_id) {
    try {
      const { accessToken, wabaId } = await getWabaAccount(organizationId)
      // With its id, the same name in another language is kept
      await deleteTemplate({ wabaId, accessToken, templateName: row.name, hsmId: row.meta_template_id })
    } catch (e) {
      if (!(e instanceof NotConnectedError)) throw e
    }
  }
  await supabaseAdmin.from('whatsapp_templates').delete().eq('id', id).eq('organization_id', organizationId)
  return true
}

/** Brings Meta's list and statuses into the local table. Editor content is kept. */
export async function syncTemplates(organizationId: string) {
  const { accessToken, wabaId } = await getWabaAccount(organizationId)
  const remote: any[] = await listTemplates({ wabaId, accessToken })
  if (remote.length) {
    const { error } = await supabaseAdmin.from('whatsapp_templates').upsert(
      remote.map((t) => ({
        organization_id: organizationId,
        name: t.name,
        language: t.language,
        category: t.category,
        status: t.status,
        compiled_payload: t.components,
        meta_template_id: t.id,
        meta_status: t.status,
        rejection_reason: t.rejected_reason && t.rejected_reason !== 'NONE' ? t.rejected_reason : null,
        updated_at: new Date().toISOString(),
      })),
      { onConflict: 'organization_id, name, language' }
    )
    if (error) throw new Error('Synchronisation impossible')
  }
  return remote.length
}

/** Once a day: the pictures Meta lends for a month are asked again before they expire. */
export async function renewTemplates() {
  const { data: mine } = await supabaseAdmin.rpc('claim_tick', { p_name: 'templates', p_every_seconds: 86_400 })
  if (!mine) return 0
  const { data, error } = await supabaseAdmin
    .from('whatsapp_templates')
    .select('organization_id')
    .eq('status', 'APPROVED')
    .lt('updated_at', new Date(Date.now() - 20 * 86_400_000).toISOString())
    .order('updated_at')
  if (error) throw error
  const until = Date.now() + 20_000
  let renewed = 0
  for (const id of new Set((data ?? []).map((t) => t.organization_id as string))) {
    if (Date.now() > until) break
    await syncTemplates(id).then(() => renewed++, (e) => console.warn(`[Templates] ${id} not renewed`, e.message))
  }
  return renewed
}

/** Meta's answer to a review, received by the webhook. */
export async function applyTemplateStatus(value: any) {
  const id = value?.message_template_id && String(value.message_template_id)
  const status = String(value?.event ?? '').toUpperCase()
  if (!id || !status) return
  if (['DELETED', 'PENDING_DELETION'].includes(status)) return
  const reason = value.reason && value.reason !== 'NONE' ? String(value.reason) : null
  const { error } = await supabaseAdmin.from('whatsapp_templates').update({ status, meta_status: status, rejection_reason: reason }).eq('meta_template_id', id)
  if (error) console.error('[Webhook] template status not saved', error.message)
}
