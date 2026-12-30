import { createClient } from '@/lib/supabase/client'
import { api } from '@/lib/api'
import { ACCEPTED_FILES, familyOf, MB } from './files'

/** Photos from a phone weigh 4 to 10 MB: resized to what WhatsApp shows, in a format it takes. */
async function lighter(file: File): Promise<File> {
  if (familyOf(file.type) !== 'image' || (ACCEPTED_FILES[file.type] && file.size < 1.5 * MB)) return file
  const bitmap = await createImageBitmap(file).catch(() => null)
  if (!bitmap) return file
  const scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const pen = canvas.getContext('2d')!
  pen.fillStyle = '#fff'
  pen.fillRect(0, 0, canvas.width, canvas.height)
  pen.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.86))
  return blob ? new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file
}

export async function prepareFile(file: File) {
  const ready = await lighter(file)
  const rule = ACCEPTED_FILES[ready.type.split(';')[0]]
  if (!rule) throw new Error('WhatsApp n’accepte pas ce format de fichier')
  if (ready.size > rule.max) throw new Error(`Fichier trop lourd : ${rule.max / MB} Mo maximum`)
  return ready
}

/** Puts a file in the project's storage. Returns its public address. */
export async function uploadFile(file: File, organizationId: string): Promise<{ url: string; name: string }> {
  const ready = await prepareFile(file)
  const place = await api('/api/upload', organizationId, { body: { type: ready.type, size: ready.size } })
  const { error } = await createClient().storage.from(place.bucket).uploadToSignedUrl(place.path, place.token, ready, { contentType: ready.type })
  if (error) throw new Error('L’envoi du fichier a échoué. Réessayez.')
  return { url: place.url, name: ready.name }
}

/** Gives a file to WhatsApp for one message. Heavy ones go through the storage: our server refuses more than 4 MB. */
export async function uploadForMessage(file: File, organizationId: string, phoneNumberId?: string | null): Promise<{ mediaId?: string; mediaUrl?: string }> {
  const ready = await prepareFile(file)
  if (ready.size > 4 * MB) return { mediaUrl: (await uploadFile(ready, organizationId)).url }
  const form = new FormData()
  form.append('file', ready)
  if (phoneNumberId) form.append('phoneNumberId', phoneNumberId)
  const response = await fetch('/api/whatsapp/upload-message-media', { method: 'POST', headers: { 'x-organization-id': organizationId }, body: form }).catch(() => null)
  const data = await response?.json().catch(() => null)
  if (!response?.ok) throw new Error(data?.error || 'L’envoi du fichier a échoué. Réessayez.')
  return { mediaId: data.mediaId }
}
