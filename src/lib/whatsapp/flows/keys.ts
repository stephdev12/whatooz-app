import { decrypt, encrypt } from '@/lib/whatsapp/encryption'

/** Flow endpoint private keys are stored encrypted; keys saved before that are still readable. */
export const sealPrivateKey = (pem: string) => encrypt(pem)
export const openPrivateKey = (stored: string) => (stored.includes('PRIVATE KEY') ? stored : decrypt(stored))
