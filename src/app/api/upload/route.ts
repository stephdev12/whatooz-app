import { randomUUID } from 'crypto'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { requireOrgMember } from '@/lib/auth/guard'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { ACCEPTED_FILES, MB } from '@/lib/files'

export const dynamic = 'force-dynamic'

const BUCKET = 'media'

/**
 * POST { type, size } — a place to put one file in the project's own storage.
 * The browser sends the file straight there: large files never go through this server.
 */
export async function POST(request: Request) {
  const g = await requireOrgMember(request, { minRole: 'AGENT' })
  if (!g.ok) return g.response
  const body = z.object({ type: z.string(), size: z.number().int().positive() }).safeParse(await request.json().catch(() => null))
  if (!body.success) return NextResponse.json({ error: 'Fichier manquant' }, { status: 400 })

  const rule = ACCEPTED_FILES[body.data.type.split(';')[0]]
  if (!rule) return NextResponse.json({ error: 'WhatsApp n’accepte pas ce format' }, { status: 415 })
  if (body.data.size > rule.max) return NextResponse.json({ error: `Fichier trop lourd : ${rule.max / MB} Mo maximum` }, { status: 413 })

  const path = `${g.ctx.orgId}/${randomUUID()}.${rule.ext}`
  const reserve = () => supabaseAdmin.storage.from(BUCKET).createSignedUploadUrl(path)
  let { data, error } = await reserve()
  if (error) {
    // First upload of the project: the storage space does not exist yet
    await supabaseAdmin.storage.createBucket(BUCKET, { public: true, fileSizeLimit: 25 * MB, allowedMimeTypes: Object.keys(ACCEPTED_FILES) })
    ;({ data, error } = await reserve())
  }
  if (error || !data) {
    console.error('[Upload]', error?.message)
    return NextResponse.json({ error: 'Le fichier n’a pas pu être enregistré. Réessayez.' }, { status: 502 })
  }
  return NextResponse.json({ bucket: BUCKET, path, token: data.token, url: supabaseAdmin.storage.from(BUCKET).getPublicUrl(path).data.publicUrl })
}
