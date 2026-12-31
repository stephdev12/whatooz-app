import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { AuthShell } from '@/components/auth/auth-shell'
import { buttonClass } from '@/components/ui/button'
import { hasRole, type OrgRole } from '@/lib/auth/roles'
import { SCOPES, matchesRedirect, parseScopes } from '@/lib/mcp/auth'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { Consent } from './consent'

export const metadata: Metadata = { title: 'Connecter une IA', robots: { index: false } }
export const dynamic = 'force-dynamic'

/** An AI app asks for access: the person chooses the business and what the app may do. */
export default async function AuthorizePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const q = await searchParams
  const { data: client } = await supabaseAdmin.from('mcp_clients').select('client_name, redirect_uris').eq('client_id', q.client_id ?? '').maybeSingle()
  if (!client || !q.redirect_uri || !matchesRedirect(client.redirect_uris, q.redirect_uri) || q.response_type !== 'code' || q.code_challenge_method !== 'S256' || !q.code_challenge) {
    return <AuthShell title="Demande non valide" text="Relancez la connexion depuis votre application d’IA." />
  }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    const query = new URLSearchParams(Object.entries(q).filter((e): e is [string, string] => typeof e[1] === 'string'))
    redirect(`/login?next=${encodeURIComponent(`/oauth/authorize?${query}`)}`)
  }

  const { data: memberships } = await supabaseAdmin.from('organization_members').select('role, organizations(id, name)').eq('user_id', user.id)
  const organizations = (memberships ?? [])
    .filter((m) => m.organizations && hasRole(m.role as OrgRole, 'MANAGER'))
    .map((m) => m.organizations as unknown as { id: string; name: string })

  if (!organizations.length) {
    return (
      <AuthShell title="Aucune entreprise à connecter" text="Il faut être responsable ou administrateur d’une entreprise dans Whatooz.">
        <Link href="/dashboard" className={buttonClass('default', 'lg', 'w-full')}>
          Ouvrir Whatooz
        </Link>
      </AuthShell>
    )
  }

  const destination = new URL(q.redirect_uri)
  return (
    <Consent
      app={client.client_name}
      host={destination.protocol === 'https:' ? destination.hostname : 'une application de cet ordinateur'}
      email={user.email ?? ''}
      organizations={organizations}
      scopes={parseScopes(q.scope).map((id) => ({ id, ...SCOPES[id] }))}
      request={{ client_id: q.client_id!, redirect_uri: q.redirect_uri, code_challenge: q.code_challenge, state: q.state }}
    />
  )
}
