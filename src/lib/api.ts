/** Calls our API for the active organization. Throws the server's own message. */
export async function api<T = any>(path: string, organizationId?: string | null, init: { method?: string; body?: unknown } = {}): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, {
      method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
      headers: {
        ...(init.body !== undefined && { 'Content-Type': 'application/json' }),
        ...(organizationId && { 'x-organization-id': organizationId }),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    })
  } catch {
    throw new Error('Connexion perdue. Vérifiez votre réseau.')
  }
  const data = await response.json().catch(() => null)
  if (!response.ok) throw Object.assign(new Error(data?.error || 'Une erreur est survenue. Réessayez.'), { data })
  return data
}
