/** Public origin of the app, without trailing slash. */
export function siteUrl(request?: Request) {
  const configured = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_SITE_URL
  if (configured) return configured.replace(/\/+$/, '')
  return request ? new URL(request.url).origin : 'https://whatooz.space'
}
