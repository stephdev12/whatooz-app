/**
 * Public origin of the app, without trailing slash.
 * whatooz.space only redirects to www: browsers follow, but SasPay, Meta and AI apps do not.
 */
export function siteUrl(request?: Request) {
  const configured = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_SITE_URL
  const site = configured || (request ? new URL(request.url).origin : 'https://www.whatooz.space')
  return site.replace(/\/+$/, '').replace('://whatooz.space', '://www.whatooz.space')
}
