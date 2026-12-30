import { ALL_SCOPES, cors, preflight } from '@/lib/mcp/auth'
import { siteUrl } from '@/lib/site'

export const dynamic = 'force-dynamic'
export const OPTIONS = preflight

export function GET(request: Request) {
  const site = siteUrl(request)
  return Response.json(
    {
      issuer: site,
      authorization_endpoint: `${site}/oauth/authorize`,
      token_endpoint: `${site}/api/oauth/token`,
      registration_endpoint: `${site}/api/oauth/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      scopes_supported: ALL_SCOPES,
    },
    { headers: cors }
  )
}
