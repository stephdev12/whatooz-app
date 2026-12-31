/**
 * Reads ?next= from the current URL, only allowing internal paths
 * (prevents open redirects such as ?next=//evil.com or ?next=https://...).
 */
export function safeNext(fallback = '/dashboard'): string {
  if (typeof window === 'undefined') return fallback
  const next = new URLSearchParams(window.location.search).get('next')
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return fallback
  return next
}

export function queryParam(name: string): string | null {
  if (typeof window === 'undefined') return null
  return new URLSearchParams(window.location.search).get(name)
}
