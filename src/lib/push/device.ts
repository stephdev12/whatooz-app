'use client'

import { api } from '@/lib/api'
import { isInstalled, isIos } from '@/lib/pwa'

/** `install`: iPhones only allow notifications to apps on the home screen */
export type PushState = 'on' | 'off' | 'blocked' | 'install' | 'unsupported'

/** Switched off by hand on this device: nothing switches it back on */
const OFF = 'whatooz_push_off'

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
const registration = () => navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready)
export const currentSubscription = async () => (supported() ? ((await registration()).pushManager.getSubscription()) : null)

export async function pushState(): Promise<PushState> {
  if (!supported()) return isIos() && !isInstalled() ? 'install' : 'unsupported'
  if (Notification.permission === 'denied') return 'blocked'
  if (Notification.permission !== 'granted') return 'off'
  return (await currentSubscription().catch(() => null)) ? 'on' : 'off'
}

/** "Chrome sur Android": enough to recognise a device in the list */
function deviceName() {
  const ua = navigator.userAgent
  const system = isIos() ? (/iPad|Macintosh/.test(ua) ? 'iPad' : 'iPhone') : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Macintosh/.test(ua) ? 'Mac' : /CrOS/.test(ua) ? 'Chromebook' : 'Linux'
  if (isInstalled()) return `Application sur ${system}`
  const browser = /Edg/.test(ua) ? 'Edge' : /OPR/.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Firefox/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : 'Safari'
  return `${browser} sur ${system}`
}

const bytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const same = (a: ArrayBuffer | null | undefined, b: Uint8Array) => {
  const own = a && new Uint8Array(a)
  return Boolean(own && own.length === b.length && own.every((x, i) => x === b[i]))
}

/** Links this device to the signed-in person. */
async function link(organizationId: string) {
  const { publicKey } = await api('/api/push', organizationId)
  if (!publicKey) throw new Error('Les notifications ne sont pas encore disponibles.')
  const { pushManager } = await registration()
  const key = bytes(publicKey)
  let subscription = await pushManager.getSubscription()
  // Made with another key: the browser refuses a second one until the first is gone
  if (subscription && !same(subscription.options.applicationServerKey, key)) {
    await subscription.unsubscribe()
    subscription = null
  }
  subscription ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
  await api('/api/push', null, { body: { ...subscription.toJSON(), name: deviceName() } })
}

/** From a tap: browsers only ask the question then. */
export async function enablePush(organizationId: string): Promise<PushState> {
  if (!supported()) return pushState()
  const answer = await Notification.requestPermission()
  if (answer !== 'granted') return answer === 'denied' ? 'blocked' : 'off'
  localStorage.removeItem(OFF)
  try {
    await link(organizationId)
  } catch (e: any) {
    // The browser's own refusals are in English
    throw new Error(e instanceof DOMException ? 'Votre navigateur n’a pas pu activer les notifications. Réessayez.' : e.message)
  }
  return 'on'
}

export async function disablePush() {
  localStorage.setItem(OFF, '1')
  await unlink()
}

/** This device receives nothing more: switched off, or the person signs out. */
export async function unlink() {
  const subscription = await currentSubscription().catch(() => null)
  if (!subscription) return
  await api('/api/push', null, { method: 'DELETE', body: { endpoint: subscription.endpoint } }).catch(() => undefined)
  await subscription.unsubscribe().catch(() => undefined)
}

/** At each opening: addresses change, people too. Silent, and only where notifications were accepted. */
export async function keepLinked(organizationId: string) {
  if (!supported() || Notification.permission !== 'granted' || localStorage.getItem(OFF)) return
  await link(organizationId).catch(() => undefined)
}
