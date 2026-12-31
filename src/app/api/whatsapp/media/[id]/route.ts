import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { requireOrgMember } from '@/lib/auth/guard'
import { META_API_BASE } from '@/lib/whatsapp/config'
import { decrypt } from '@/lib/whatsapp/encryption'

export const dynamic = 'force-dynamic'

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    // Meta media IDs are numeric: refuse anything else (no arbitrary Graph paths)
    if (!id || !/^\d{5,30}$/.test(id)) {
      return new NextResponse('Invalid media id', { status: 400 })
    }

    const guard = await requireOrgMember(request) // reads ?orgId=
    if (!guard.ok) return guard.response
    const orgId = guard.ctx.orgId

    // Multi-number orgs: any connected token of the org can read its media
    const { data: config } = await supabaseAdmin
      .from('whatsapp_config')
      .select('access_token_encrypted')
      .eq('organization_id', orgId)
      .not('access_token_encrypted', 'is', null)
      .order('is_default', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (!config?.access_token_encrypted) {
      return new NextResponse('WhatsApp not configured', { status: 400 })
    }

    const accessToken = decrypt(config.access_token_encrypted)

    // 1. Get media URL
    const mediaRes = await fetch(`${META_API_BASE}/${id}`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    })

    if (!mediaRes.ok) {
      return new NextResponse('Failed to fetch media metadata', { status: mediaRes.status })
    }

    const mediaData = await mediaRes.json()
    const url = mediaData.url
    const mimeType = mediaData.mime_type

    if (!url) {
      return new NextResponse('Media URL not found', { status: 404 })
    }

    // 2. Download media
    const fileRes = await fetch(url, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    })

    if (!fileRes.ok) {
      return new NextResponse('Failed to download media file', { status: fileRes.status })
    }

    // 3. Proxy the response
    const headers = new Headers()
    // Sent by a customer: shown when it is a plain picture, sound, film or PDF, saved otherwise
    const shown = /^(image\/(jpeg|png|gif|webp|avif|heic|heif|bmp|tiff)|audio\/[\w.+-]+|video\/[\w.+-]+|application\/pdf)\b/i.test(mimeType ?? '')
    headers.set('Content-Type', shown ? mimeType : 'application/octet-stream')
    if (!shown) headers.set('Content-Disposition', 'attachment')
    headers.set('X-Content-Type-Options', 'nosniff')
    headers.set('Cache-Control', 'private, max-age=86400')

    return new NextResponse(fileRes.body, {
      status: 200,
      headers,
    })
  } catch (error) {
    console.error('[Media Proxy Error]', error)
    return new NextResponse('Internal Server Error', { status: 500 })
  }
}
