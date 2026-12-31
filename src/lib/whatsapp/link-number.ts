import { randomInt } from 'crypto'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { checkQuota } from '@/lib/quota'
import { shareKey } from './flows/live'
import { decrypt, encrypt } from './encryption'
import { MetaError } from './errors'
import { debugTokenInfo, getWabaPhoneNumbers, registerNumber, requestAppData, subscribeWabaToApp, type MetaPhoneInfo } from './meta-api'

/** Something the person can read and act on. */
export class LinkError extends Error {
  /** The number already has a two-step code: only the person knows it */
  constructor(
    message: string,
    readonly needsPin = false
  ) {
    super(message)
  }
}

/** Columns the browser may see: never the token. */
export const NUMBER_FIELDS =
  'id, phone_number_id, waba_id, display_phone_number, verified_name, phone_label, quality_rating, is_default, connected, coexists, history_state, history_progress, disconnect_reason, created_at, updated_at'

/**
 * Opens the number to sending, the way Meta asks: a number kept in the WhatsApp Business app is ready as it is,
 * any other must be registered once with a six-digit code. Returns that code when it is new.
 */
export async function activate(phone: MetaPhoneInfo, accessToken: string, known?: string) {
  if (phone.is_on_biz_app || phone.platform_type === 'CLOUD_API') return null
  const pin = known || String(randomInt(100_000, 1_000_000))
  try {
    await registerNumber({ phoneNumberId: phone.id, accessToken, pin })
    return pin
  } catch (e) {
    if (e instanceof MetaError && (e.code === 133005 || e.code === 131031)) {
      throw new LinkError(known ? 'Ce code n’est pas le bon.' : 'Ce numéro est protégé par un code à 6 chiffres.', true)
    }
    throw e instanceof MetaError ? new LinkError(e.message) : e
  }
}

/** Address book and past messages of the WhatsApp Business app. Meta accepts it once, the first day. */
export async function requestPast(phoneNumberId: string, accessToken: string) {
  const ask = (kind: 'smb_app_state_sync' | 'history') =>
    requestAppData({ phoneNumberId, accessToken, kind }).then(
      () => true,
      (e) => {
        console.warn(`[Numbers] ${kind} refused`, e?.message)
        return false
      }
    )
  await ask('smb_app_state_sync')
  const asked = await ask('history')
  await supabaseAdmin.from('whatsapp_config').update({ history_state: asked ? 'requested' : 'failed', history_progress: 0 }).eq('phone_number_id', phoneNumberId)
}

/**
 * Links a WhatsApp number to a workspace. The token must give access to the account, and the
 * number must belong to it: what the browser announces is only a hint.
 */
export async function linkNumber(input: { organizationId: string; accessToken: string; wabaId?: string; phoneNumberId?: string; pin?: string }) {
  const { organizationId, accessToken, phoneNumberId } = input
  const wabas = input.wabaId ? [input.wabaId] : await accountsOf(accessToken)
  let found: { wabaId: string; phone: MetaPhoneInfo } | null = null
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

  const { data: existing } = await supabaseAdmin
    .from('whatsapp_config')
    .select('id, organization_id, connected, history_state, two_step_pin_encrypted')
    .eq('phone_number_id', phone.id)
    .maybeSingle()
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
  const row = {
    organization_id: organizationId,
    phone_number_id: phone.id,
    waba_id: wabaId,
    access_token_encrypted: encrypt(accessToken),
    display_phone_number: phone.display_phone_number,
    verified_name: phone.verified_name ?? null,
    quality_rating: phone.quality_rating ?? null,
    coexists: Boolean(phone.is_on_biz_app),
    disconnect_reason: null,
    status: 'active',
    // Not until it is open to sending: a refused code leaves it "to check" with its token kept
    connected: false,
    updated_at: new Date().toISOString(),
  }
  const { count } = await supabaseAdmin.from('whatsapp_config').select('id', { count: 'exact', head: true }).eq('organization_id', organizationId)
  const saved = existing
    ? await supabaseAdmin.from('whatsapp_config').update(row).eq('id', existing.id).select('id').single()
    : await supabaseAdmin.from('whatsapp_config').insert({ ...row, is_default: !count, phone_label: phone.verified_name || 'Principal' }).select('id').single()
  if (saved.error) throw saved.error

  let pin: string | null = null
  let needsPin: string | undefined
  try {
    pin = await activate(phone, accessToken, input.pin ?? (existing?.two_step_pin_encrypted ? decrypt(existing.two_step_pin_encrypted) : undefined))
  } catch (e) {
    if (!(e instanceof LinkError) || !e.needsPin) throw e
    // Meta's code is spent: the number stays here, waiting for its own code
    needsPin = e.message
  }
  // A number linked again after a break can bring its past back; one already here has it
  if (phone.is_on_biz_app && !(existing?.connected && existing.history_state)) await requestPast(phone.id, accessToken)
  if (!needsPin) await shareKey(organizationId, { phoneNumberId: phone.id, accessToken }).catch((e) => console.warn('[Numbers] forms key refused', e?.message))
  const { data, error } = await supabaseAdmin
    .from('whatsapp_config')
    .update({ connected: listening && !needsPin, ...(pin && { two_step_pin_encrypted: encrypt(pin) }) })
    .eq('id', saved.data.id)
    .select(NUMBER_FIELDS)
    .single()
  if (error) throw error
  return { number: data, needsPin }
}

async function accountsOf(accessToken: string) {
  const info = await debugTokenInfo({ inputToken: accessToken })
  return info.granular_scopes?.find((s) => s.scope === 'whatsapp_business_management')?.target_ids ?? []
}
