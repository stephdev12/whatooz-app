import { randomUUID } from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { requireOrgMember } from '@/lib/auth/guard'
import { supabaseAdmin } from '@/lib/supabase/admin'

export const dynamic = 'force-dynamic'

const BUCKET = 'media'
const MB = 1024 * 1024
/** Formats accepted by the WhatsApp Cloud API, with its size limits. */
const ACCEPTED: Record<string, { ext: string; max: number }> = {
  'image/jpeg': { ext: 'jpg', max: 5 * MB },
  'image/png': { ext: 'png', max: 5 * MB },
  'image/webp': { ext: 'webp', max: 5 * MB },
  'video/mp4': { ext: 'mp4', max: 16 * MB },
  'video/3gpp': { ext: '3gp', max: 16 * MB },
  'audio/mpeg': { ext: 'mp3', max: 16 * MB },
  'audio/ogg': { ext: 'ogg', max: 16 * MB },
  'audio/mp4': { ext: 'm4a', max: 16 * MB },
  'audio/aac': { ext: 'aac', max: 16 * MB },
  'application/pdf': { ext: 'pdf', max: 25 * MB },
  'application/msword': { ext: 'doc', max: 25 * MB },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': { ext: 'docx', max: 25 * MB },
  'application/vnd.ms-excel': { ext: 'xls', max: 25 * MB },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': { ext: 'xlsx', max: 25 * MB },
}

/** POST /api/upload — stores a file in the project's own storage and returns its public URL. */
export async function POST(request: NextRequest) {
  const g = await requireOrgMember(request, { minRole: 'AGENT' })
  if (!g.ok) return g.response

  const file = (await request.formData().catch(() => null))?.get('file')
  if (!(file instanceof File)) return NextResponse.json({ error: 'Fichier manquant' }, { status: 400 })
  const type = file.type.split(';')[0]
  const rule = ACCEPTED[type]
  if (!rule) return NextResponse.json({ error: 'Format non pris en charge par WhatsApp' }, { status: 415 })
  if (file.size > rule.max) {
    return NextResponse.json({ error: `Fichier trop lourd : ${rule.max / MB} Mo maximum` }, { status: 413 })
  }

  const path = `${g.ctx.orgId}/${randomUUID()}.${rule.ext}`
  const send = () => supabaseAdmin.storage.from(BUCKET).upload(path, file, { contentType: type, cacheControl: '31536000' })
  let { error } = await send()
  if (error && /bucket not found/i.test(error.message)) {
    await supabaseAdmin.storage.createBucket(BUCKET, { public: true })
    ;({ error } = await send())
  }
  if (error) {
    console.error('[Upload]', error.message)
    return NextResponse.json({ error: "Le fichier n'a pas pu être enregistré. Réessayez." }, { status: 502 })
  }

  const { data } = supabaseAdmin.storage.from(BUCKET).getPublicUrl(path)
  return NextResponse.json({ success: true, url: data.publicUrl, filename: file.name, size: file.size, mimeType: type })
}
