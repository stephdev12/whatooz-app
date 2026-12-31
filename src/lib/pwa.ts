'use client'

import { useSyncExternalStore } from 'react'

/** Chrome, Edge and Android let the page open their install window, once per event */
interface InstallPrompt extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}
declare global {
  interface Window {
    __install?: InstallPrompt | null
  }
  interface Navigator {
    standalone?: boolean
  }
}

export const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
export const isInstalled = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true

export type Install = 'installed' | 'ready' | 'ios' | 'mac' | 'none'

function state(): Install {
  if (isInstalled()) return 'installed'
  if (window.__install) return 'ready'
  if (isIos()) return 'ios'
  if (/Macintosh/.test(navigator.userAgent) && /Safari/.test(navigator.userAgent) && !/Chrome|Firefox|Edg/.test(navigator.userAgent)) return 'mac'
  return 'none'
}
const subscribe = (tell: () => void) => {
  window.addEventListener('whatooz:install', tell)
  return () => window.removeEventListener('whatooz:install', tell)
}

/** How Whatooz can be installed here. */
export const useInstall = () => useSyncExternalStore(subscribe, state, () => 'none' as Install)

/** Opens the browser's own window. True when the person accepted. */
export async function install() {
  const event = window.__install
  if (!event) return false
  await event.prompt()
  const { outcome } = await event.userChoice
  window.__install = null
  window.dispatchEvent(new Event('whatooz:install'))
  return outcome === 'accepted'
}
