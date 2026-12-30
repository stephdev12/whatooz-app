/** AI services usable for automatic replies. All speak the OpenAI chat format. */
export type ProviderId = 'included' | 'gemini' | 'groq' | 'openrouter' | 'kie' | 'custom'

export interface ProviderInfo {
  id: ProviderId
  name: string
  hint: string
  baseUrl?: string
  keyUrl?: string
  /** First match in the provider's live model list is preselected. */
  prefer: RegExp[]
  /** Providers without a model list: the model is typed. */
  fallbackModel?: string
}

export const PROVIDERS: ProviderInfo[] = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    hint: 'Gratuit pour démarrer, très bon français',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    keyUrl: 'https://aistudio.google.com/apikey',
    prefer: [/^gemini-[\d.]+-flash-lite$/, /^gemini-[\d.]+-flash$/, /flash-lite/, /flash/],
    fallbackModel: 'gemini-3.5-flash-lite',
  },
  {
    id: 'groq',
    name: 'Groq',
    hint: 'Le plus rapide, offre gratuite limitée',
    baseUrl: 'https://api.groq.com/openai/v1',
    keyUrl: 'https://console.groq.com/keys',
    prefer: [/gpt-oss-120b/, /gpt-oss-20b/, /llama.*70b/],
    fallbackModel: 'openai/gpt-oss-120b',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    hint: 'Des centaines de modèles, certains gratuits',
    baseUrl: 'https://openrouter.ai/api/v1',
    keyUrl: 'https://openrouter.ai/keys',
    prefer: [/google\/gemini-[\d.]+-flash-lite$/, /flash-lite/, /:free$/],
  },
  {
    id: 'kie',
    name: 'Kie.ai',
    hint: 'Crédits prépayés, conversation seule',
    keyUrl: 'https://kie.ai/api-key',
    prefer: [],
    fallbackModel: 'gemini-3-6-flash-openai',
  },
  {
    id: 'custom',
    name: 'Autre service',
    hint: 'Toute adresse compatible OpenAI',
    prefer: [],
  },
]

export const providerInfo = (id: string) => PROVIDERS.find((p) => p.id === id)

/** Kie.ai exposes one address per model. */
export function resolveBaseUrl(provider: string, model: string | null, customUrl: string | null) {
  if (provider === 'kie') return `https://api.kie.ai/${encodeURIComponent(model || 'gemini-3-6-flash-openai')}/v1`
  if (provider === 'custom') return (customUrl ?? '').replace(/\/+$/, '').replace(/\/chat\/completions$/, '')
  return providerInfo(provider)?.baseUrl ?? ''
}

export function pickModel(provider: string, models: string[]) {
  const info = providerInfo(provider)
  // Highest version first, so a new release is preferred without an update of this file
  const sorted = [...models].sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
  for (const re of info?.prefer ?? []) {
    const hit = sorted.find((m) => re.test(m))
    if (hit) return hit
  }
  return info?.fallbackModel ?? models[0] ?? null
}
