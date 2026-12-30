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
import { FlowJsonSerializer } from './parser'
import { FlowValidator, type VisualScreen } from './validator'
import type { ComponentType } from './registry'

export const FLOW_CATEGORIES = [
  'SIGN_UP', 'SIGN_IN', 'APPOINTMENT_BOOKING', 'LEAD_GENERATION', 'CONTACT_US', 'CUSTOMER_SUPPORT', 'SURVEY', 'OTHER',
] as const

const cleanCategories = (list?: string[]) => {
  const valid = (list ?? []).map((c) => String(c).trim().toUpperCase()).filter((c) => (FLOW_CATEGORIES as readonly string[]).includes(c))
  return valid.length ? [...new Set(valid)] : ['OTHER']
}

const PUBLISH_HINT =
  'Le formulaire est enregistré en brouillon. Meta demande une entreprise vérifiée pour le publier ; vous pouvez déjà le tester.'

/** The short form used to describe a form: a title and its questions. */
export interface SimpleScreen {
  title: string
  button?: string
  fields: {
    type: 'titre' | 'texte' | 'champ' | 'paragraphe' | 'choix_unique' | 'choix_multiple' | 'liste' | 'date' | 'accord'
    label: string
    name?: string
    required?: boolean
    help?: string
    options?: string[]
  }[]
}

const FIELD_TYPES: Record<SimpleScreen['fields'][number]['type'], ComponentType> = {
  titre: 'TextHeading',
  texte: 'TextBody',
  champ: 'TextInput',
  paragraphe: 'TextArea',
  choix_unique: 'RadioButtons',
  choix_multiple: 'CheckboxGroup',
  liste: 'Dropdown',
  date: 'DatePicker',
  accord: 'OptIn',
}

export const slug = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40)

/** Turns the short form into the editor's screens, chained one after the other. */
export function screensFromSimple(screens: SimpleScreen[]): VisualScreen[] {
  const names = new Set<string>()
  const ids = screens.map((_, i) => `SCREEN_${String.fromCharCode(65 + i)}`)
  return screens.map((screen, i) => ({
    id: ids[i],
    title: screen.title.slice(0, 30),
    terminal: i === screens.length - 1,
    successAction: i < screens.length - 1 ? { type: 'navigate' as const, nextScreenId: ids[i + 1] } : undefined,
    components: [
      ...screen.fields.map((f, j) => {
        const type = FIELD_TYPES[f.type]
        const isText = f.type === 'titre' || f.type === 'texte'
        let name = isText ? undefined : slug(f.name || f.label) || `champ_${j + 1}`
        for (let n = 2; name && names.has(name); n++) name = `${slug(f.name || f.label)}_${n}`
        if (name) names.add(name)
        return {
          id: `c_${i}_${j}`,
          type,
          label: f.label,
          ...(name && { name, required: f.required ?? true }),
          ...(f.help && { helper_text: f.help }),
          ...(f.options && { options: f.options.map((title, k) => ({ id: `${k + 1}_${slug(title) || 'option'}`, title: title.slice(0, 30) })) }),
        }
      }),
      { id: `c_${i}_footer`, type: 'Footer' as const, label: screen.button || (i === screens.length - 1 ? 'Envoyer' : 'Continuer') },
    ],
  }))
}

export function flowJsonFromScreens(screens: VisualScreen[]) {
  const check = FlowValidator.validate(screens, '6.0')
  if (!check.isValid) throw new Error(check.errors.join(' '))
  return FlowJsonSerializer.serialize(screens, '6.0')
}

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
  input: FlowTexts & { name: string; categories?: string[]; flowJson: Record<string, any>; publish?: boolean }
) {
  const { accessToken, wabaId } = await getWabaAccount(organizationId)
  const categories = cleanCategories(input.categories)
  const metaFlow = await createWabaFlow({ wabaId, accessToken, name: input.name, categories, flowJson: input.flowJson })

  let status = 'DRAFT'
  let warning: string | undefined
  if (input.publish) {
    try {
      await publishWabaFlow({ flowId: metaFlow.id, accessToken })
      status = 'PUBLISHED'
    } catch (e) {
      console.warn('[Flows] publication refused', e)
      warning = PUBLISH_HINT
    }
  }
  const { data, error } = await supabaseAdmin
    .from('whatsapp_flows')
    .insert({
      organization_id: organizationId,
      meta_flow_id: metaFlow.id,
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
  if (error) throw new Error('Formulaire créé chez Meta mais non enregistré ici : synchronisez la liste.')
  return { flow: data, warning }
}

export async function updateFlow(
  organizationId: string,
  id: string,
  input: FlowTexts & { name?: string; categories?: string[]; flowJson?: Record<string, any>; publish?: boolean }
) {
  const row = await getFlow(organizationId, id)
  if (!row) return null
  const flowJson: Record<string, any> = {
    ...(input.flowJson ?? row.flow_json),
    _ui_meta: { ...row.flow_json?._ui_meta, ...input.flowJson?._ui_meta, ...uiMeta(input) },
  }
  const patch: Record<string, unknown> = { flow_json: flowJson, updated_at: new Date().toISOString() }
  if (input.name) patch.name = input.name
  if (input.categories) patch.categories = cleanCategories(input.categories)
  let warning: string | undefined

  // The work is saved here first, whatever Meta answers next
  const { error } = await supabaseAdmin.from('whatsapp_flows').update(patch).eq('id', row.id)
  if (error) throw new Error('Formulaire non enregistré')

  if (input.flowJson || input.publish) {
    const sync: Record<string, unknown> = {}
    try {
      const { accessToken, wabaId } = await getWabaAccount(organizationId)
      if (!row.meta_flow_id) {
        const created = await createWabaFlow({ wabaId, accessToken, name: input.name || row.name, categories: row.categories, flowJson })
        sync.meta_flow_id = created.id
        sync.status = 'DRAFT'
      } else if (input.flowJson) {
        await updateWabaFlowJson({ flowId: row.meta_flow_id, accessToken, flowJson })
      }
      if (input.publish) {
        try {
          await publishWabaFlow({ flowId: (sync.meta_flow_id as string) || row.meta_flow_id, accessToken })
          sync.status = 'PUBLISHED'
        } catch (e) {
          console.warn('[Flows] publication refused', e)
          if (row.status !== 'PUBLISHED') warning = PUBLISH_HINT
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
