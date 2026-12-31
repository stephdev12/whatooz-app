import { ALL_SCOPES, cors, preflight } from '@/lib/mcp/auth'
import { siteUrl } from '@/lib/site'

export const dynamic = 'force-dynamic'
export const OPTIONS = preflight

export function GET(request: Request) {
  const site = siteUrl(request)
  return Response.json(
    {
      resource: `${site}/api/mcp`,
      authorization_servers: [site],
      scopes_supported: ALL_SCOPES,
      bearer_methods_supported: ['header'],
      resource_name: 'Whatooz',
    },
    { headers: cors }
  )
}
