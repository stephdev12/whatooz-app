import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { authenticate, cors, preflight } from '@/lib/mcp/auth'
import { createServer } from '@/lib/mcp/server'
import { siteUrl } from '@/lib/site'

export const dynamic = 'force-dynamic'
export const maxDuration = 60
export const OPTIONS = preflight

/**
 * MCP endpoint (streamable HTTP, stateless): one JSON answer per request.
 * Works with Claude, ChatGPT, Cursor and any MCP app.
 */
export async function POST(request: Request) {
  const connection = await authenticate(request)
  if (!connection) {
    return Response.json(
      { jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Connexion requise' } },
      {
        status: 401,
        headers: { ...cors, 'WWW-Authenticate': `Bearer resource_metadata="${siteUrl(request)}/.well-known/oauth-protected-resource/api/mcp"` },
      }
    )
  }
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  const server = createServer(connection)
  await server.connect(transport)
  const response = await transport.handleRequest(request)
  const headers = new Headers(response.headers)
  for (const [k, v] of Object.entries(cors)) headers.set(k, v)
  return new Response(response.body, { status: response.status, headers })
}

const noStream = () => Response.json({ error: 'Utilisez POST' }, { status: 405, headers: { ...cors, Allow: 'POST, OPTIONS' } })
export const GET = noStream
export const DELETE = noStream
