'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import {
  Plus, Loader2, Trash2, Mail, Copy, Check, RefreshCw, Key, X, Send, Clock, ChevronDown, Users, Crown,
} from 'lucide-react'
import { useOrganization } from '@/hooks/use-organization'
import { usePermissions } from '@/hooks/use-permissions'
import { cn } from '@/lib/utils'

type Role = 'OWNER' | 'ADMIN' | 'MANAGER' | 'AGENT' | 'VIEWER'

type Member = {
  member_id: string
  user_id: string
  role: Role
  joined_at: string
  full_name: string
  email: string
  avatar_url: string | null
}

type Invitation = {
  id: string
  email: string
  role: Role
  expires_at: string
  last_sent_at: string
  send_count: number
  expired: boolean
}

const ROLES: Record<Role, { title: string; desc: string; badge: string }> = {
  OWNER: { title: 'Propriétaire', desc: 'Contrôle total de l’espace', badge: 'text-amber-600 bg-amber-500/10 ring-amber-500/20 dark:text-amber-400' },
  ADMIN: { title: 'Administrateur', desc: 'Équipe, intégrations WhatsApp, facturation et retraits', badge: 'text-red-600 bg-red-500/10 ring-red-500/20 dark:text-red-400' },
  MANAGER: { title: 'Manager', desc: 'Automatisations, agents IA, campagnes et catalogue', badge: 'text-[#c2410c] bg-[#fe5105]/10 ring-[#fe5105]/20 dark:text-[#ff8a50]' },
  AGENT: { title: 'Agent', desc: 'Répond aux clients dans la boîte de réception', badge: 'text-blue-600 bg-blue-500/10 ring-blue-500/20 dark:text-blue-400' },
  VIEWER: { title: 'Observateur', desc: 'Consultation uniquement, sans modification', badge: 'text-zinc-600 bg-zinc-500/10 ring-zinc-500/20 dark:text-zinc-400' },
}
const RANK: Record<Role, number> = { VIEWER: 0, AGENT: 1, MANAGER: 2, ADMIN: 3, OWNER: 4 }

/** Mirrors server rules (api/organization/members): OWNER untouchable, only OWNER manages ADMINs. */
function canManage(me: Role, target: Role) {
  if (target === 'OWNER') return false
  if (me === 'OWNER') return true
  return me === 'ADMIN' && target !== 'ADMIN'
}
function grantableRoles(me: Role): Role[] {
  if (me === 'OWNER') return ['ADMIN', 'MANAGER', 'AGENT', 'VIEWER']
  if (me === 'ADMIN') return ['MANAGER', 'AGENT', 'VIEWER']
  return []
}

function initials(name: string, email: string) {
  const src = (name || email || '?').trim()
  const parts = src.split(/\s+/)
  return (parts.length > 1 ? parts[0][0] + parts[1][0] : src.slice(0, 2)).toUpperCase()
}

function timeAgo(iso: string) {
  const d = Math.round((Date.now() - Date.parse(iso)) / 60000)
  if (d < 1) return 'à l’instant'
  if (d < 60) return `il y a ${d} min`
  if (d < 1440) return `il y a ${Math.round(d / 60)} h`
  return `il y a ${Math.round(d / 1440)} j`
}

export default function TeamPage() {
  const { activeOrganization, activeRole } = useOrganization()
  const { isAdmin } = usePermissions()
  const myRole = ((activeRole as Role) || 'VIEWER') as Role
  const orgId = activeOrganization?.id

  const [members, setMembers] = useState<Member[]>([])
  const [invitations, setInvitations] = useState<Invitation[]>([])
  const [loading, setLoading] = useState(true)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [accessCode, setAccessCode] = useState('')
  const [codeBusy, setCodeBusy] = useState(false)
  const [copied, setCopied] = useState<string | null>(null)

  const api = useCallback(
    async (url: string, init: RequestInit = {}) => {
      const res = await fetch(url, {
        ...init,
        headers: { 'Content-Type': 'application/json', 'x-organization-id': orgId!, ...(init.headers || {}) },
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Une erreur est survenue')
      return data
    },
    [orgId]
  )

  const load = useCallback(async () => {
    if (!orgId) return
    setLoading(true)
    try {
      const [m, inv, code] = await Promise.all([
        api('/api/organization/members'),
        isAdmin ? api('/api/organization/invitations').catch(() => ({ invitations: [] })) : { invitations: [] },
        isAdmin ? api('/api/organization/access-code').catch(() => ({})) : {},
      ])
      setMembers(m.members || [])
      setInvitations(inv.invitations || [])
      if ((code as any).access_code) setAccessCode((code as any).access_code)
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [orgId, isAdmin, api])

  useEffect(() => {
    load()
  }, [load])

  const sortedMembers = useMemo(
    () => [...members].sort((a, b) => RANK[b.role] - RANK[a.role] || a.full_name.localeCompare(b.full_name)),
    [members]
  )

  async function copy(text: string, key: string) {
    await navigator.clipboard.writeText(text)
    setCopied(key)
    setTimeout(() => setCopied(null), 1600)
  }

  async function changeRole(m: Member, role: Role) {
    setBusyId(m.user_id)
    try {
      await api('/api/organization/members', { method: 'PATCH', body: JSON.stringify({ targetUserId: m.user_id, role }) })
      setMembers((list) => list.map((x) => (x.user_id === m.user_id ? { ...x, role } : x)))
      toast.success(`${m.full_name || m.email} est maintenant ${ROLES[role].title}`)
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setBusyId(null)
    }
  }

  async function removeMember(m: Member) {
    if (!confirm(`Retirer ${m.full_name || m.email} de l’équipe ? Ses conversations assignées seront libérées.`)) return
    setBusyId(m.user_id)
    try {
      await api('/api/organization/members', { method: 'DELETE', body: JSON.stringify({ targetUserId: m.user_id }) })
      setMembers((list) => list.filter((x) => x.user_id !== m.user_id))
      toast.success('Membre retiré')
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setBusyId(null)
    }
  }

  async function resend(inv: Invitation) {
    setBusyId(inv.id)
    try {
      const r = await api('/api/organization/invitations', { method: 'POST', body: JSON.stringify({ resendId: inv.id }) })
      if (r.emailSent) toast.success(`Invitation renvoyée à ${inv.email}`)
      else {
        await copy(r.link, inv.id)
        toast.warning('E-mail non envoyé : nouveau lien copié, partagez-le manuellement.')
      }
      load()
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setBusyId(null)
    }
  }

  async function revoke(inv: Invitation) {
    if (!confirm(`Annuler l’invitation de ${inv.email} ?`)) return
    setBusyId(inv.id)
    try {
      await api('/api/organization/invitations', { method: 'DELETE', body: JSON.stringify({ id: inv.id }) })
      setInvitations((list) => list.filter((x) => x.id !== inv.id))
      toast.success('Invitation annulée')
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setBusyId(null)
    }
  }

  async function regenerateCode() {
    if (!confirm('Régénérer le code ? L’ancien code ne fonctionnera plus.')) return
    setCodeBusy(true)
    try {
      const d = await api('/api/organization/access-code', { method: 'POST' })
      setAccessCode(d.access_code)
      toast.success('Nouveau code généré')
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setCodeBusy(false)
    }
  }

  return (
    <div className="mx-auto w-full max-w-4xl px-4 pb-28 pt-5 sm:px-6 sm:pb-10 sm:pt-8">
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">Équipe</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {members.length} membre{members.length > 1 ? 's' : ''}
            {invitations.length > 0 && ` · ${invitations.length} invitation${invitations.length > 1 ? 's' : ''} en attente`}
          </p>
        </div>
        {isAdmin && (
          <button
            onClick={() => setInviteOpen(true)}
            className="hidden h-11 shrink-0 items-center gap-2 rounded-xl bg-[#fe5105] px-4 text-sm font-semibold text-white shadow-[0_8px_24px_-10px_rgba(254,81,5,0.7)] transition hover:bg-[#e94a04] active:scale-[0.98] sm:inline-flex"
          >
            <Plus className="h-4 w-4" /> Inviter un membre
          </button>
        )}
      </div>

      {loading ? (
        <div className="mt-6 space-y-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-[72px] animate-pulse rounded-2xl bg-muted/60" />
          ))}
        </div>
      ) : (
        <>
          {/* Pending invitations */}
          {isAdmin && invitations.length > 0 && (
            <section className="mt-6">
              <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">En attente</h2>
              <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-dashed border-border bg-card">
                {invitations.map((inv) => (
                  <li key={inv.id} className="flex items-center gap-3 p-3 sm:p-4">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                      <Mail className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-foreground">{inv.email}</p>
                      <p className="flex items-center gap-1 text-xs text-muted-foreground">
                        <Clock className="h-3 w-3" />
                        {inv.expired ? 'Expirée' : `Envoyée ${timeAgo(inv.last_sent_at)}`} · {ROLES[inv.role]?.title}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <IconBtn label="Renvoyer" onClick={() => resend(inv)} disabled={busyId === inv.id}>
                        {busyId === inv.id ? <Loader2 className="h-4 w-4 animate-spin" /> : copied === inv.id ? <Check className="h-4 w-4 text-emerald-500" /> : <Send className="h-4 w-4" />}
                      </IconBtn>
                      <IconBtn label="Annuler" onClick={() => revoke(inv)} disabled={busyId === inv.id} danger>
                        <X className="h-4 w-4" />
                      </IconBtn>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Members */}
          <section className="mt-6">
            <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Membres</h2>
            <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
              {sortedMembers.map((m) => {
                const editable = isAdmin && canManage(myRole, m.role)
                return (
                  <li key={m.user_id} className="flex items-center gap-3 p-3 sm:p-4">
                    {m.avatar_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={m.avatar_url} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover" />
                    ) : (
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#fe5105]/80 to-[#ff8a50] text-sm font-semibold text-white">
                        {initials(m.full_name, m.email)}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 truncate text-sm font-medium text-foreground">
                        {m.full_name || m.email.split('@')[0]}
                        {m.role === 'OWNER' && <Crown className="h-3.5 w-3.5 shrink-0 text-amber-500" />}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">{m.email}</p>
                    </div>

                    {editable ? (
                      <div className="relative shrink-0">
                        <select
                          aria-label="Rôle"
                          value={m.role}
                          disabled={busyId === m.user_id}
                          onChange={(e) => changeRole(m, e.target.value as Role)}
                          className={cn(
                            'h-8 cursor-pointer appearance-none rounded-full pl-3 pr-7 text-xs font-semibold ring-1 ring-inset outline-none',
                            ROLES[m.role].badge
                          )}
                        >
                          {grantableRoles(myRole).map((r) => (
                            <option key={r} value={r}>{ROLES[r].title}</option>
                          ))}
                        </select>
                        <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 opacity-60" />
                      </div>
                    ) : (
                      <span className={cn('shrink-0 rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset', ROLES[m.role]?.badge)}>
                        {ROLES[m.role]?.title ?? m.role}
                      </span>
                    )}

                    {editable && (
                      <IconBtn label="Retirer" onClick={() => removeMember(m)} disabled={busyId === m.user_id} danger>
                        {busyId === m.user_id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                      </IconBtn>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>

          {/* Access code: secondary way to join */}
          {isAdmin && accessCode && (
            <section className="mt-6 rounded-2xl border border-border bg-card p-4 sm:p-5">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-muted">
                  <Key className="h-4 w-4 text-muted-foreground" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-semibold text-foreground">Code d’accès de l’équipe</h3>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                    Toute personne qui saisit ce code sur <span className="font-medium">/join</span> rejoint l’équipe comme Agent. Préférez les invitations par e-mail pour choisir le rôle.
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <code className="rounded-lg bg-muted px-3 py-1.5 font-mono text-sm font-semibold tracking-[0.2em] text-foreground">{accessCode}</code>
                    <IconBtn label="Copier" onClick={() => copy(accessCode, 'code')}>
                      {copied === 'code' ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
                    </IconBtn>
                    <IconBtn label="Régénérer" onClick={regenerateCode} disabled={codeBusy}>
                      <RefreshCw className={cn('h-4 w-4', codeBusy && 'animate-spin')} />
                    </IconBtn>
                  </div>
                </div>
              </div>
            </section>
          )}

          {!isAdmin && (
            <p className="mt-6 flex items-center gap-2 rounded-2xl bg-muted/50 p-4 text-sm text-muted-foreground">
              <Users className="h-4 w-4 shrink-0" /> Seuls les administrateurs peuvent inviter ou gérer les membres.
            </p>
          )}
        </>
      )}

      {/* Mobile floating action */}
      {isAdmin && (
        <button
          onClick={() => setInviteOpen(true)}
          className="fixed bottom-[calc(env(safe-area-inset-bottom)+5.5rem)] right-4 z-30 inline-flex h-14 items-center gap-2 rounded-full bg-[#fe5105] px-5 text-sm font-semibold text-white shadow-[0_12px_32px_-8px_rgba(254,81,5,0.8)] active:scale-95 sm:hidden"
        >
          <Plus className="h-5 w-5" /> Inviter
        </button>
      )}

      {inviteOpen && (
        <InviteSheet
          myRole={myRole}
          onClose={() => setInviteOpen(false)}
          onInvited={() => {
            setInviteOpen(false)
            load()
          }}
          api={api}
        />
      )}
    </div>
  )
}

function IconBtn({
  label, onClick, disabled, danger, children,
}: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-muted disabled:opacity-50',
        danger ? 'hover:text-red-500' : 'hover:text-foreground'
      )}
    >
      {children}
    </button>
  )
}

/** Bottom sheet on mobile, centered dialog on desktop. */
function InviteSheet({
  myRole, onClose, onInvited, api,
}: {
  myRole: Role
  onClose: () => void
  onInvited: () => void
  api: (url: string, init?: RequestInit) => Promise<any>
}) {
  const roles = grantableRoles(myRole)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role>('AGENT')
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [fallbackLink, setFallbackLink] = useState<string | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setSending(true)
    setError('')
    try {
      const r = await api('/api/organization/invitations', {
        method: 'POST',
        body: JSON.stringify({ email, role, message }),
      })
      if (r.emailSent) {
        toast.success(`Invitation envoyée à ${email}`)
        onInvited()
      } else {
        // Email provider not configured or failed: give the admin the link to share
        setFallbackLink(r.link)
      }
    } catch (err: any) {
      setError(err.message)
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl border border-border bg-background p-5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] shadow-2xl animate-in slide-in-from-bottom-8 duration-200 sm:max-w-md sm:rounded-3xl sm:p-6">
        <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-muted sm:hidden" />
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-foreground">Inviter un membre</h2>
          <button onClick={onClose} aria-label="Fermer" className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-muted">
            <X className="h-4 w-4" />
          </button>
        </div>

        {fallbackLink ? (
          <div className="mt-4 space-y-4">
            <p className="text-sm text-muted-foreground">
              L’invitation est créée, mais l’e-mail n’a pas pu être envoyé. Partagez ce lien avec <strong className="text-foreground">{email}</strong> (WhatsApp, SMS…) :
            </p>
            <div className="break-all rounded-xl bg-muted p-3 font-mono text-xs text-foreground">{fallbackLink}</div>
            <button
              onClick={async () => {
                await navigator.clipboard.writeText(fallbackLink)
                toast.success('Lien copié')
                onInvited()
              }}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#fe5105] text-[15px] font-semibold text-white"
            >
              <Copy className="h-4 w-4" /> Copier le lien
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-4 space-y-5">
            <div>
              <label htmlFor="invite-email" className="mb-1.5 block text-sm font-medium text-foreground">Adresse e-mail</label>
              <input
                id="invite-email"
                type="email"
                required
                autoFocus
                inputMode="email"
                autoComplete="off"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="prenom@entreprise.com"
                className="h-12 w-full rounded-xl border border-border bg-card px-4 text-[15px] text-foreground outline-none transition focus:border-[#fe5105] focus:ring-2 focus:ring-[#fe5105]/20"
              />
            </div>

            <fieldset>
              <legend className="mb-1.5 text-sm font-medium text-foreground">Rôle</legend>
              <div className="space-y-2">
                {roles.map((r) => (
                  <label
                    key={r}
                    className={cn(
                      'flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition',
                      role === r ? 'border-[#fe5105] bg-[#fe5105]/5 ring-1 ring-[#fe5105]/30' : 'border-border hover:bg-muted/50'
                    )}
                  >
                    <input type="radio" name="role" value={r} checked={role === r} onChange={() => setRole(r)} className="mt-1 accent-[#fe5105]" />
                    <span>
                      <span className="block text-sm font-semibold text-foreground">{ROLES[r].title}</span>
                      <span className="block text-xs leading-relaxed text-muted-foreground">{ROLES[r].desc}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            <div>
              <label htmlFor="invite-msg" className="mb-1.5 block text-sm font-medium text-foreground">
                Message personnel <span className="font-normal text-muted-foreground">(facultatif)</span>
              </label>
              <textarea
                id="invite-msg"
                rows={2}
                maxLength={500}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Bienvenue dans l’équipe !"
                className="w-full resize-none rounded-xl border border-border bg-card px-4 py-3 text-sm text-foreground outline-none transition focus:border-[#fe5105] focus:ring-2 focus:ring-[#fe5105]/20"
              />
            </div>

            {error && <p className="rounded-xl bg-red-500/10 p-3 text-sm text-red-600 dark:text-red-400">{error}</p>}

            <button
              type="submit"
              disabled={sending}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#fe5105] text-[15px] font-semibold text-white shadow-[0_8px_24px_-10px_rgba(254,81,5,0.7)] transition hover:bg-[#e94a04] active:scale-[0.98] disabled:opacity-60"
            >
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              Envoyer l’invitation
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
