'use client'

import { useEffect } from 'react'

/** Installation, notifications and the offline page rest on this worker. */
export function Pwa() {
  useEffect(() => {
    if ('serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').catch(() => undefined)
  }, [])
  return null
}
