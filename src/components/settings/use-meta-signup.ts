'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

declare global {
  interface Window {
    fbAsyncInit?: () => void
    FB?: { init: (o: Record<string, unknown>) => void; login: (done: (r: any) => void, o: Record<string, unknown>) => void }
  }
}

const APP_ID = process.env.NEXT_PUBLIC_META_APP_ID || '1638932931226462'
const CONFIG_ID = process.env.NEXT_PUBLIC_META_CONFIG_ID || '1065810779669643'

export interface MetaAnswer {
  code: string
  wabaId?: string
  phoneNumberId?: string
}

/** Meta's own window to link a WhatsApp number. It must open right on the click, so its script loads before. */
export function useMetaSignup() {
  const [state, setState] = useState<'loading' | 'ready' | 'blocked'>('loading')
  const chosen = useRef<Omit<MetaAnswer, 'code'>>({})

  useEffect(() => {
    if (window.FB) return setState('ready')
    window.fbAsyncInit = () => {
      window.FB!.init({ appId: APP_ID, cookie: true, xfbml: false, version: 'v26.0' })
      setState('ready')
    }
    if (!document.getElementById('facebook-jssdk')) {
      const script = Object.assign(document.createElement('script'), { id: 'facebook-jssdk', src: 'https://connect.facebook.net/fr_FR/sdk.js', async: true })
      script.onerror = () => {
        script.remove()
        setState('blocked')
      }
      document.body.append(script)
    }
    const timer = setTimeout(() => !window.FB && setState('blocked'), 12_000)
    return () => clearTimeout(timer)
  }, [])

  // The window tells which account and number were chosen
  useEffect(() => {
    const listen = (event: MessageEvent) => {
      if (!/^https:\/\/([\w-]+\.)?facebook\.com$/.test(event.origin)) return
      try {
        const message = typeof event.data === 'string' ? JSON.parse(event.data) : event.data
        if (message?.type === 'WA_EMBEDDED_SIGNUP' && String(message.event).startsWith('FINISH')) {
          chosen.current = { wabaId: message.data?.waba_id, phoneNumberId: message.data?.phone_number_id }
        }
      } catch {
        // Other messages of that window
      }
    }
    window.addEventListener('message', listen)
    return () => window.removeEventListener('message', listen)
  }, [])

  /** null when the person closed the window */
  const start = useCallback(
    () =>
      new Promise<MetaAnswer | null>((done) => {
        chosen.current = {}
        window.FB!.login((r) => done(r.authResponse?.code ? { code: r.authResponse.code, ...chosen.current } : null), {
          config_id: CONFIG_ID,
          response_type: 'code',
          override_default_response_type: true,
          extras: { featureType: 'whatsapp_business_app_onboarding', sessionInfoVersion: '3', version: 'v4-public-preview' },
        })
      }),
    []
  )
  return { state, start }
}
