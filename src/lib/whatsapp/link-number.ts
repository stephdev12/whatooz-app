import { supabaseAdmin } from '@/lib/supabase/admin'
import { checkQuota } from '@/lib/quota'
import { encrypt } from './encryption'
import { debugTokenInfo, getWabaPhoneNumbers, subscribeWabaToApp } from './meta-api'

/** Something the person can read and act on. */
export class LinkError extends Error {}

/** Columns the browser may see: never the token. */
export const NUMBER_FIELDS = 'id, phone_number_id, waba_id, display_phone_number, verified_name, phone_label, quality_rating, is_default, connected, created_at'

/**
 * Links a WhatsApp number to a workspace. The token must give access to the account, and the
 * number must belong to it: what the browser announces is only a hint.
 */
export async function linkNumber(input: { organizationId: string; accessToken: string; wabaId?: string; phoneNumberId?: string }) {
  const { organizationId, accessToken, phoneNumberId } = input
  const wabas = input.wabaId ? [input.wabaId] : await accountsOf(accessToken)
  let found: { wabaId: string; phone: Awaited<ReturnType<typeof getWabaPhoneNumbers>>[number] } | null = null
  for (const wabaId of wabas) {
    const phones = await getWabaPhoneNumbers({ wabaId, accessToken })
    // Without a hint, the last number added is the one just linked
    const phone = phoneNumberId ? phones.find((p) => p.id === phoneNumberId) : phones.at(-1)
    if (phone) {
      found = { wabaId, phone }
      break
    }
  }
  if (!found) throw new LinkError('Aucun numéro WhatsApp trouvé sur ce compte Meta.')
  const { wabaId, phone } = found

  const { data: existing } = await supabaseAdmin.from('whatsapp_config').select('id, organization_id').eq('phone_number_id', phone.id).maybeSingle()
  if (existing && existing.organization_id !== organizationId) {
    throw new LinkError('Ce numéro est déjà relié à un autre espace. Retirez-le d’abord là-bas.')
  }
  if (!existing) {
    const quota = await checkQuota(organizationId, 'whatsapp_numbers')
    if (!quota.allowed) throw new LinkError(quota.error ?? 'Votre forfait ne permet pas d’ajouter un numéro.')
  }

  // Without this, Meta does not send us the messages received
  const listening = await subscribeWabaToApp({ wabaId, accessToken }).then(
    () => true,
    (e) => {
      console.warn('[Numbers] subscription refused', e)
      return false
    }
  )
  const { count } = await supabaseAdmin.from('whatsapp_config').select('id', { count: 'exact', head: true }).eq('organization_id', organizationId)
  const row = {
    organization_id: organizationId,
    phone_number_id: phone.id,
    waba_id: wabaId,
    access_token_encrypted: encrypt(accessToken),
    display_phone_number: phone.display_phone_number,
    verified_name: phone.verified_name ?? null,
    quality_rating: phone.quality_rating ?? null,
    status: 'active',
    connected: listening,
    updated_at: new Date().toISOString(),
  }
  const saved = existing
    ? await supabaseAdmin.from('whatsapp_config').update(row).eq('id', existing.id).select(NUMBER_FIELDS).single()
    : await supabaseAdmin.from('whatsapp_config').insert({ ...row, is_default: !count, phone_label: phone.verified_name || 'Principal' }).select(NUMBER_FIELDS).single()
  if (saved.error) throw saved.error
  return saved.data
}

async function accountsOf(accessToken: string) {
  const info = await debugTokenInfo({ inputToken: accessToken })
  return info.granular_scopes?.find((s) => s.scope === 'whatsapp_business_management')?.target_ids ?? []
}
