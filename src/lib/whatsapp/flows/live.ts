import { randomBytes } from 'crypto'
import { siteUrl } from '@/lib/site'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { decrypt } from '@/lib/whatsapp/encryption'
import { setFlowEndpoint, uploadFlowKey } from '@/lib/whatsapp/meta-api'
import { FlowCrypto } from './crypto'
import { openPrivateKey, sealPrivateKey } from './keys'

/** The workspace's key pair, made the first time it is needed. */
async function keysOf(organizationId: string) {
  const read = () => supabaseAdmin.from('flow_keys').select('public_key_pem, private_key_encrypted').eq('organization_id', organizationId).maybeSingle()
  const { data } = await read()
  if (data) return data
  const { publicKey, privateKey } = FlowCrypto.generateKeyPair()
  // Two requests at once: the first pair written is the one kept
  await supabaseAdmin
    .from('flow_keys')
    .upsert({ organization_id: organizationId, public_key_pem: publicKey, private_key_encrypted: sealPrivateKey(privateKey) }, { onConflict: 'organization_id', ignoreDuplicates: true })
  const { data: kept, error } = await read()
  if (error || !kept) throw new Error('Clé non enregistrée')
  return kept
}

export async function privateKeyOf(organizationId: string) {
  const { data } = await supabaseAdmin.from('flow_keys').select('private_key_encrypted').eq('organization_id', organizationId).maybeSingle()
  return data ? openPrivateKey(data.private_key_encrypted) : null
}

/** WhatsApp encrypts with the key kept on the number that sends: a number linked later needs it too. */
export async function shareKey(organizationId: string, number: { phoneNumberId: string; accessToken: string }) {
  const { data } = await supabaseAdmin.from('flow_keys').select('public_key_pem').eq('organization_id', organizationId).maybeSingle()
  if (data) await uploadFlowKey({ ...number, publicKey: data.public_key_pem })
}

/** Ties a form to its data: the key on every number, then our address on the form. */
export async function connectLive(organizationId: string, form: { id: string; metaFlowId: string; accessToken: string }) {
  const { data: config } = await supabaseAdmin.from('flow_endpoint_configs').select('target_url').eq('flow_id', form.id).maybeSingle()
  if (!config?.target_url) throw new Error('Ce formulaire demande des données en direct : indiquez l’adresse de votre serveur.')
  const { public_key_pem: publicKey } = await keysOf(organizationId)
  const { data: numbers } = await supabaseAdmin
    .from('whatsapp_config')
    .select('phone_number_id, access_token_encrypted')
    .eq('organization_id', organizationId)
    .eq('connected', true)
    .not('access_token_encrypted', 'is', null)
  await Promise.all((numbers ?? []).map((n) => uploadFlowKey({ phoneNumberId: n.phone_number_id, accessToken: decrypt(n.access_token_encrypted), publicKey })))
  await setFlowEndpoint({ flowId: form.metaFlowId, accessToken: form.accessToken, endpointUri: `${siteUrl()}/api/whatsapp/flows/${form.id}/data`, applicationId: process.env.META_APP_ID })
}

export const newSecret = () => `wz_${randomBytes(24).toString('base64url')}`
