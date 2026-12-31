import { supabaseAdmin } from '@/lib/supabase/admin'
import {
  createWabaFlow,
  deleteWabaFlow,
  getWabaFlowDetails,
  listWabaFlows,
  publishWabaFlow,
  updateWabaFlowJson,
} from '@/lib/whatsapp/meta-api'
import { getWabaAccount, NotConnectedError } from '@/lib/whatsapp/account'

export { flowJsonFromScreens, screensFromSimple, slug, type SimpleScreen } from './build'

export const FLOW_CATEGORIES = [
  'SIGN_UP', 'SIGN_IN', 'APPOINTMENT_BOOKING', 'LEAD_GENERATION', 'CONTACT_US', 'CUSTOMER_SUPPORT', 'SURVEY', 'OTHER',
] as const

const cleanCategories = (list?: string[]) => {
  const valid = (list ?? []).map((c) => String(c).trim().toUpperCase()).filter((c) => (FLOW_CATEGORIES as readonly string[]).includes(c))
  return valid.length ? [...new Set(valid)] : ['OTHER']
}

const PUBLISH_HINT =
  'Le formulaire est enregistré en brouillon. Meta demande une entreprise vérifiée pour le publier ; vous pouvez déjà le tester.'

interface FlowTexts {
  flowCta?: string
  bodyText?: string
  headerText?: string
  headerImageUrl?: string
  footerText?: string
}
const uiMeta = (t: FlowTexts) =>
  Object.fromEntries(
    Object.entries({
      flow_cta: t.flowCta,
      body_text: t.bodyText,
      header_text: t.headerText,
      header_image_url: t.headerImageUrl,
      footer_text: t.footerText,
    }).filter(([, v]) => v !== undefined)
  )

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function getFlow(organizationId: string, id: string) {
  const { data } = await supabaseAdmin
    .from('whatsapp_flows')
    .select('*')
    .eq('organization_id', organizationId)
    .eq(UUID.test(id) ? 'id' : 'meta_flow_id', id)
    .maybeSingle()
  return data
}

export async function createFlow(
  organizationId: string,
  input: FlowTexts & { name: string; categories?: string[]; flowJson: Record<string, any>; publish?: boolean; draft?: boolean }
) {
  const categories = cleanCategories(input.categories)
  let metaId: string | null = null
  let status = 'DRAFT'
  let warning: string | undefined
  if (!input.draft) {
    try {
      const { accessToken, wabaId } = await getWabaAccount(organizationId)
      metaId = (await createWabaFlow({ wabaId, accessToken, name: input.name, categories, flowJson: input.flowJson })).id
      if (input.publish) {
        try {
          await publishWabaFlow({ flowId: metaId, accessToken })
          status = 'PUBLISHED'
        } catch (e) {
          console.warn('[Flows] publication refused', e)
          warning = PUBLISH_HINT
        }
      }
    } catch (e: any) {
      warning = e instanceof NotConnectedError ? `Enregistré ici. ${e.message}` : `Enregistré ici, mais refusé par Meta : ${e.message}`
    }
  }
  const { data, error } = await supabaseAdmin
    .from('whatsapp_flows')
    .insert({
      organization_id: organizationId,
      meta_flow_id: metaId,
      name: input.name,
      categories,
      status,
      flow_json: {
        ...input.flowJson,
        _ui_meta: { flow_cta: 'Ouvrir', body_text: `${input.name} : appuyez pour répondre.`, ...uiMeta(input) },
      },
    })
    .select()
    .single()
  if (error) throw new Error('Formulaire non enregistré')
  return { flow: data, warning }
}

export async function updateFlow(
  organizationId: string,
  id: string,
  /** draft: kept here only, customers go on seeing the published version */
  input: FlowTexts & { name?: string; categories?: string[]; flowJson?: Record<string, any>; publish?: boolean; draft?: boolean }
) {
  const row = await getFlow(organizationId, id)
  if (!row) return null
  const flowJson: Record<string, any> = {
    ...(input.flowJson ?? row.flow_json),
    _ui_meta: { ...row.flow_json?._ui_meta, ...input.flowJson?._ui_meta, ...uiMeta(input) },
  }
  // Changes the customers do not see yet
  if (input.flowJson) flowJson._ui_meta.pending = true
  const patch: Record<string, unknown> = { flow_json: flowJson, updated_at: new Date().toISOString() }
  if (input.name) patch.name = input.name
  if (input.categories) patch.categories = cleanCategories(input.categories)
  let warning: string | undefined

  // The work is saved here first, whatever Meta answers next
  const { error } = await supabaseAdmin.from('whatsapp_flows').update(patch).eq('id', row.id)
  if (error) throw new Error('Formulaire non enregistré')

  if (!input.draft && (input.flowJson || input.publish)) {
    const sync: Record<string, unknown> = {}
    try {
      const { accessToken, wabaId } = await getWabaAccount(organizationId)
      if (!row.meta_flow_id) {
        const created = await createWabaFlow({ wabaId, accessToken, name: input.name || row.name, categories: row.categories, flowJson })
        sync.meta_flow_id = created.id
        sync.status = 'DRAFT'
      } else if (input.flowJson || flowJson._ui_meta.pending || row.status !== 'PUBLISHED') {
        await updateWabaFlowJson({ flowId: row.meta_flow_id, accessToken, flowJson })
      }
      if (input.publish) {
        try {
          await publishWabaFlow({ flowId: (sync.meta_flow_id as string) || row.meta_flow_id, accessToken })
          sync.status = 'PUBLISHED'
          sync.flow_json = { ...flowJson, _ui_meta: { ...flowJson._ui_meta, pending: undefined } }
        } catch (e) {
          console.warn('[Flows] publication refused', e)
          warning = row.status === 'PUBLISHED' ? 'Enregistré, mais Meta a refusé la mise en ligne. Vos clients voient encore l’ancienne version.' : PUBLISH_HINT
        }
      }
    } catch (e: any) {
      warning = e instanceof NotConnectedError ? `Enregistré ici. ${e.message}` : `Enregistré ici, mais refusé par Meta : ${e.message}`
    }
    if (Object.keys(sync).length) await supabaseAdmin.from('whatsapp_flows').update(sync).eq('id', row.id)
  }
  return { flow: await getFlow(organizationId, row.id), warning }
}

export async function deleteFlow(organizationId: string, id: string) {
  const row = await getFlow(organizationId, id)
  if (!row) return false
  if (row.meta_flow_id) {
    try {
      const { accessToken } = await getWabaAccount(organizationId)
      await deleteWabaFlow({ flowId: row.meta_flow_id, accessToken })
    } catch (e) {
      console.warn('[Flows] Meta deletion skipped', e)
    }
  }
  await supabaseAdmin.from('whatsapp_flows').delete().eq('id', row.id)
  return true
}

/** Local forms, completed with those created in Meta's own tool and their live status. */
export async function listFlows(organizationId: string) {
  const { data: local, error } = await supabaseAdmin
    .from('whatsapp_flows')
    .select('*')
    .eq('organization_id', organizationId)
    .order('created_at', { ascending: false })
  if (error) throw error
  let flows: any[] = local ?? []
  let connected = false
  try {
    const { accessToken, wabaId } = await getWabaAccount(organizationId)
    const remote: any[] = await listWabaFlows({ wabaId, accessToken })
    connected = true
    for (const mf of remote) {
      const known = flows.find((f) => f.meta_flow_id === mf.id)
      if (known) {
        if (known.status !== mf.status) {
          known.status = mf.status
          await supabaseAdmin.from('whatsapp_flows').update({ status: mf.status }).eq('id', known.id)
        }
        known.validation_errors = mf.validation_errors ?? []
        continue
      }
      const details: any = await getWabaFlowDetails({ flowId: mf.id, accessToken }).catch(() => null)
      const json = details?.flow_json
      const { data: imported } = await supabaseAdmin
        .from('whatsapp_flows')
        .insert({
          organization_id: organizationId,
          meta_flow_id: mf.id,
          name: mf.name,
          categories: mf.categories || ['OTHER'],
          status: mf.status,
          flow_json: (typeof json === 'string' ? JSON.parse(json) : json) ?? { version: '6.0', screens: [] },
        })
        .select()
        .single()
      if (imported) flows = [imported, ...flows]
    }
  } catch (e) {
    if (!(e instanceof NotConnectedError)) console.warn('[Flows] Meta list unavailable', e)
  }
  return { flows, connected }
}
