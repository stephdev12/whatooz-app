import { NextRequest, NextResponse } from 'next/server'
import { requireOrgMember } from '@/lib/auth/guard'
import { decrypt } from '@/lib/whatsapp/encryption'
import { META_API_BASE } from '@/lib/whatsapp/config'
import { getWhatsAppConfig } from '@/lib/whatsapp/config-resolver'

export const dynamic = 'force-dynamic'

/** Gives a file to WhatsApp, from the number that will send it. Returns its media id. */
export async function POST(request: NextRequest) {
  const guard = await requireOrgMember(request, { minRole: 'AGENT' })
  if (!guard.ok) return guard.response

  const form = await request.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) return NextResponse.json({ error: 'Fichier manquant' }, { status: 400 })

  const config: any = await getWhatsAppConfig({
    organizationId: guard.ctx.orgId,
    phoneNumberId: (form!.get('phoneNumberId') as string) || null,
    select: 'access_token_encrypted, phone_number_id',
  })
  if (!config?.access_token_encrypted || !config.phone_number_id) {
    return NextResponse.json({ error: 'Aucun numéro WhatsApp connecté' }, { status: 400 })
  }

  const upload = new FormData()
  upload.append('messaging_product', 'whatsapp')
  upload.append('file', file)
  const response = await fetch(`${META_API_BASE}/${config.phone_number_id}/media`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${decrypt(config.access_token_encrypted)}` },
    body: upload,
  }).catch(() => null)
  const data = await response?.json().catch(() => null)
  if (!response?.ok || !data?.id) {
    console.error('[Upload message media]', data?.error ?? 'no answer')
    return NextResponse.json({ error: data?.error?.message ? `WhatsApp refuse ce fichier : ${data.error.message}` : 'WhatsApp n’a pas répondu. Réessayez.' }, { status: 422 })
  }
  return NextResponse.json({ mediaId: data.id })
}
