import { NextResponse } from 'next/server'

/**
 * Return from Meta's hosted sign-up page. Nothing is linked here: anyone could forge this
 * address, so the settings page asks the signed-in person to confirm first.
 */
export function GET(request: Request) {
  const from = new URL(request.url).searchParams
  const to = new URL('/dashboard/settings/numbers', process.env.NEXT_PUBLIC_SITE_URL || request.url)
  const code = from.get('code')
  if (code) to.searchParams.set('code', code)
  else to.searchParams.set('refus', '1')
  return NextResponse.redirect(to)
}
