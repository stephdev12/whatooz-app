import { createECDH, createHash } from 'node:crypto'
import webpush from 'web-push'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { siteUrl } from '@/lib/site'
import { rolesFor, type NoticeKind } from './kinds'

export interface Notice {
  title: string
  body: string
  /** Page opened by a tap */
  url: string
  /** A newer notice about the same thing replaces the previous one */
  tag: string
  /** The open app already shows this by itself */
  quiet?: boolean
}
export interface Device {
  id: string
  endpoint: string
  p256dh: string
  auth: string
}

/** Identifies Whatooz to Apple, Google and Mozilla. The public half is derived: the two can never disagree. */
export function pushKeys() {
  const privateKey = process.env.VAPID_PRIVATE_KEY
  if (!privateKey) return null
  const pair = createECDH('prime256v1')
  pair.setPrivateKey(Buffer.from(privateKey, 'base64url'))
  return { publicKey: pair.getPublicKey().toString('base64url'), privateKey }
}

/** Only the push services of browsers: this address comes from outside and the server will call it. */
export function isPushService(endpoint: string) {
  try {
    const url = new URL(endpoint)
    return url.protocol === 'https:' && !url.port && !url.username && /(^|\.)(googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/.test(url.hostname)
  } catch {
    return false
  }
}

const short = (text: string, max: number) => {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line
}

/** Sends to these devices and forgets those that are gone. Returns how many accepted it. */
export async function sendTo(devices: Device[], notice: Notice) {
  const keys = pushKeys()
  if (!keys || !devices.length) return 0
  const payload = JSON.stringify({ ...notice, title: short(notice.title, 80), body: short(notice.body, 240) })
  const gone: string[] = []
  const results = await Promise.all(
    devices.map(async (d) => {
      try {
        await webpush.sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, payload, {
          // Refused when it is not https, as on a developer's computer
          vapidDetails: { subject: siteUrl().replace(/^http:/, 'https:'), ...keys },
          TTL: 86_400,
          urgency: 'high',
          // A phone that was off gets the last one of each subject, not all of them
          topic: createHash('sha256').update(notice.tag).digest('base64url').slice(0, 32),
          timeout: 8000,
        })
        return true
      } catch (e: any) {
        if (e?.statusCode === 404 || e?.statusCode === 410) gone.push(d.id)
        else console.error('[Push] not delivered', e?.statusCode ?? '', e?.body || e?.message)
        return false
      }
    })
  )
  if (gone.length) await supabaseAdmin.from('push_devices').delete().in('id', gone)
  return results.filter(Boolean).length
}

/**
 * Tells the team, or one person of it. Never throws: a notification must not undo what it announces.
 * `only` is the person concerned, `except` the one who did it.
 */
export async function tell(organizationId: string, kind: NoticeKind, notice: Notice, to: { only?: string | null; except?: string | null } = {}) {
  try {
    const { data, error } = await supabaseAdmin.rpc('notice_devices', {
      p_org: organizationId,
      p_kind: kind,
      p_roles: rolesFor(kind),
      p_only: to.only ?? null,
      p_except: to.except ?? null,
    })
    if (error) throw error
    // The person may have several workspaces: the page has to open in the right one
    const url = `${notice.url}${notice.url.includes('?') ? '&' : '?'}espace=${organizationId}`
    return await sendTo((data ?? []) as Device[], { ...notice, url })
  } catch (e) {
    console.error('[Push]', e)
    return 0
  }
}
