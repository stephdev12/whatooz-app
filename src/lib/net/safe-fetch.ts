import http from 'node:http'
import https from 'node:https'
import dns from 'node:dns'
import { BlockList, isIP } from 'node:net'

/**
 * fetch() for URLs typed by users (HTTP node, webhooks, media links).
 * Only public http(s) hosts are reachable: the address is checked at connection time,
 * so neither a redirect nor a DNS change can lead to an internal service.
 */
const blocked = new BlockList()
for (const [net, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) blocked.addSubnet(net, prefix, 'ipv4')
for (const [net, prefix] of [
  ['::', 128], ['::1', 128], ['64:ff9b::', 96], ['100::', 64], ['2001:db8::', 32],
  ['fc00::', 7], ['fe80::', 10], ['ff00::', 8],
] as const) blocked.addSubnet(net, prefix, 'ipv6')

export function isPublicAddress(address: string): boolean {
  const mapped = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)
  const ip = mapped ? mapped[1] : address
  const family = isIP(ip)
  if (!family) return false
  if (family === 6 && /^::ffff:/i.test(ip)) return false
  return !blocked.check(ip, family === 4 ? 'ipv4' : 'ipv6')
}

const FORBIDDEN = 'Adresse non autorisée : seules les adresses publiques sont accessibles.'

const publicLookup: typeof dns.lookup = ((hostname: string, options: any, callback: any) => {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err)
    const list = addresses as unknown as dns.LookupAddress[]
    if (!list.length || list.some((a) => !isPublicAddress(a.address))) return callback(new Error(FORBIDDEN))
    if (options?.all) return callback(null, list)
    callback(null, list[0].address, list[0].family)
  })
}) as any

interface SafeInit {
  method?: string
  headers?: Record<string, string>
  body?: string | Uint8Array | null
  signal?: AbortSignal
  timeoutMs?: number
  maxBytes?: number
}

function request(url: URL, init: SafeInit): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const host = url.hostname.replace(/^\[|\]$/g, '')
    if (isIP(host) && !isPublicAddress(host)) return reject(new Error(FORBIDDEN))
    const req = (url.protocol === 'https:' ? https : http).request(
      url,
      { method: init.method ?? 'GET', headers: init.headers, lookup: publicLookup, signal: init.signal, timeout: init.timeoutMs ?? 15000 },
      (res) => {
        const chunks: Buffer[] = []
        let size = 0
        res.on('data', (c: Buffer) => {
          size += c.length
          if (size > (init.maxBytes ?? 5 * 1024 * 1024)) req.destroy(new Error('Réponse trop volumineuse'))
          else chunks.push(c)
        })
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }))
        res.on('error', reject)
      }
    )
    req.on('timeout', () => req.destroy(new Error('Délai de réponse dépassé')))
    req.on('error', reject)
    if (init.body) req.write(init.body)
    req.end()
  })
}

export async function safeFetch(input: string, init: SafeInit = {}): Promise<Response> {
  let url: URL
  try {
    url = new URL(input)
  } catch {
    throw new Error('URL invalide')
  }
  let current = init
  for (let hop = 0; hop < 4; hop++) {
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error(FORBIDDEN)
    const res = await request(url, current)
    const location = res.headers.location
    if ([301, 302, 303, 307, 308].includes(res.status) && location) {
      const next = new URL(location, url)
      // Credentials never follow a redirect to another origin
      if (next.origin !== url.origin && current.headers) {
        current = {
          ...current,
          headers: Object.fromEntries(Object.entries(current.headers).filter(([k]) => !/^(authorization|cookie|x-api-key)$/i.test(k))),
        }
      }
      if (res.status === 303 || (res.status < 303 && (current.method ?? 'GET') !== 'GET')) current = { ...current, method: 'GET', body: null }
      url = next
      continue
    }
    const headers = new Headers()
    for (const [k, v] of Object.entries(res.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v)
    const empty = res.status === 204 || res.status === 304
    return new Response(empty ? null : new Uint8Array(res.body), { status: Math.min(599, Math.max(200, res.status)), headers })
  }
  throw new Error('Trop de redirections')
}
