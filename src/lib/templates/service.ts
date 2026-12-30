import { supabaseAdmin } from '@/lib/supabase/admin'
import { createTemplate, deleteTemplate, listTemplates } from '@/lib/whatsapp/meta-api'
import { getWabaAccount, NotConnectedError } from '@/lib/whatsapp/account'
import { compileTemplate } from './compiler'
import { validateTemplate } from './validator'
import type { WhatoozTemplate } from './types'

export async function getTemplate(organizationId: string, id: string) {
  const { data } = await supabaseAdmin
    .from('whatsapp_templates')
    .select('*')
    .eq('organization_id', organizationId)
    .eq('id', id)
    .maybeSingle()
  return data
}

export async function saveTemplateDraft(organizationId: string, template: Partial<WhatoozTemplate>, id?: string) {
  const row = {
    organization_id: organizationId,
    name: template.name,
    category: template.category,
    language: template.language,
    definition_json: { ...template, organization_id: organizationId },
    updated_at: new Date().toISOString(),
  }
  const query = id
    ? supabaseAdmin.from('whatsapp_templates').update(row).eq('id', id).eq('organization_id', organizationId)
    : supabaseAdmin.from('whatsapp_templates').insert({ ...row, status: 'DRAFT' })
  const { data, error } = await query.select().single()
  if (error?.code === '23505') throw new Error('Un modèle porte déjà ce nom dans cette langue.')
  if (error) throw new Error('Modèle non enregistré')
  return data
}

/** Checks the template and sends it to Meta for approval. */
export async function submitTemplate(organizationId: string, id: string) {
  const row = await getTemplate(organizationId, id)
  if (!row) throw new Error('Modèle introuvable')
  const template = row.definition_json as WhatoozTemplate
  const check = validateTemplate(template)
  if (!check.valid) throw Object.assign(new Error(check.errors[0]?.message ?? 'Modèle incomplet'), { details: check.errors })

  const compiled = compileTemplate(template)
  const { accessToken, wabaId } = await getWabaAccount(organizationId)
  const meta = await createTemplate({
    wabaId,
    accessToken,
    name: template.name,
    language: template.language,
    category: template.category,
    components: compiled.components,
  })
  const { data, error } = await supabaseAdmin
    .from('whatsapp_templates')
    .update({
      status: meta.status,
      compiled_payload: compiled,
      meta_template_id: meta.id,
      meta_status: meta.status,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .select()
    .single()
  if (error) throw new Error('Modèle envoyé à Meta mais non mis à jour ici : synchronisez la liste.')
  return data
}

export async function removeTemplate(organizationId: string, id: string) {
  const row = await getTemplate(organizationId, id)
  if (!row) return false
  if (row.meta_template_id) {
    try {
      const { accessToken, wabaId } = await getWabaAccount(organizationId)
      await deleteTemplate({ wabaId, accessToken, templateName: row.name })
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
        rejection_reason: t.rejected_reason || null,
        updated_at: new Date().toISOString(),
      })),
      { onConflict: 'organization_id, name, language' }
    )
    if (error) throw new Error('Synchronisation impossible')
  }
  return remote.length
}
