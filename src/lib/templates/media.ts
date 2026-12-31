import { createHash } from 'crypto'
import { ACCEPTED_FILES } from '@/lib/files'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { exampleMedia, isOnlyLent } from './fill'

const COPY_TIMEOUT_MS = 15_000

/** Copies into our storage the example files that only Meta has. The same file always gets the same address. */
export async function withOwnMedia(organizationId: string, components: Record<string, any>[]): Promise<Record<string, any>[]> {
  const own = async (part: Record<string, any>): Promise<Record<string, any>> => {
    if (part.cards) return { ...part, cards: await Promise.all(part.cards.map(async (card: any) => ({ ...card, components: await withOwnMedia(organizationId, card.components ?? []) }))) }
    const link = isOnlyLent(part) && exampleMedia(part)
    if (!link) return part
    try {
      const file = await fetch(link, { signal: AbortSignal.timeout(COPY_TIMEOUT_MS) })
      const type = (file.headers.get('content-type') ?? '').split(';')[0]
      const rule = ACCEPTED_FILES[type]
      if (!file.ok || !rule) throw new Error(`HTTP ${file.status}, ${type || 'no type'}`)
      const bytes = new Uint8Array(await file.arrayBuffer())
      if (!bytes.length || bytes.length > rule.max) throw new Error(`${bytes.length} bytes`)
      const bucket = supabaseAdmin.storage.from('media')
      const path = `${organizationId}/${createHash('sha256').update(new URL(link).pathname).digest('hex').slice(0, 32)}.${rule.ext}`
      const { error } = await bucket.upload(path, bytes, { contentType: type, upsert: true })
      if (error) throw error
      return { ...part, example: { ...part.example, header_url: [bucket.getPublicUrl(path).data.publicUrl] } }
    } catch (e: any) {
      console.error('[Templates] example file not copied', e?.message ?? e)
      return part
    }
  }
  return Promise.all(components.map(own))
}
