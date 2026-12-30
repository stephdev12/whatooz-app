import { NextResponse } from 'next/server'
import { requireOrgMember } from '@/lib/auth/guard'
import { listModels } from '@/lib/ai/assistant'
import { pickModel, providerInfo, resolveBaseUrl } from '@/lib/ai/providers'
import { getAssistantSettings } from '@/lib/ai/settings'
import { decrypt } from '@/lib/whatsapp/encryption'

export const dynamic = 'force-dynamic'

/** Checks a key against its service and returns the models it gives access to. */
export async function POST(request: Request) {
  const g = await requireOrgMember(request, { minRole: 'ADMIN' })
  if (!g.ok) return g.response
  const { provider, api_key, base_url } = (await request.json().catch(() => ({}))) ?? {}
  const info = providerInfo(provider)
  if (!info) return NextResponse.json({ error: 'Service inconnu' }, { status: 400 })

  let apiKey = typeof api_key === 'string' ? api_key.trim() : ''
  if (!apiKey) {
    const saved = await getAssistantSettings(g.ctx.orgId)
    const sameDestination = saved?.provider === provider && (provider !== 'custom' || saved?.base_url === base_url)
    if (saved?.api_key_encrypted && sameDestination) apiKey = decrypt(saved.api_key_encrypted)
  }
  if (!apiKey) return NextResponse.json({ error: 'Ajoutez votre clé' }, { status: 400 })
  // Kie.ai has no list of models: the key is checked by the first test
  if (provider === 'kie') return NextResponse.json({ models: [info.fallbackModel], suggested: info.fallbackModel })
  try {
    const models = await listModels({ apiKey, baseURL: resolveBaseUrl(provider, null, base_url ?? null) })
    return NextResponse.json({ models, suggested: pickModel(provider, models) })
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'Service injoignable' }, { status: 422 })
  }
}
