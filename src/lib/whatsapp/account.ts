import { decrypt } from './encryption'
import { getWhatsAppConfig } from './config-resolver'

export class NotConnectedError extends Error {
  constructor() {
    super('Aucun compte WhatsApp connecté. Reliez votre numéro dans Réglages › Numéros.')
  }
}

/** Token and account of the organization's main number (templates and Flows belong to the account). */
export async function getWabaAccount(organizationId: string) {
  const config: any = await getWhatsAppConfig({ organizationId })
  if (!config?.access_token_encrypted || !config.waba_id) throw new NotConnectedError()
  return {
    accessToken: decrypt(config.access_token_encrypted),
    wabaId: config.waba_id as string,
    phoneNumberId: config.phone_number_id as string,
  }
}
