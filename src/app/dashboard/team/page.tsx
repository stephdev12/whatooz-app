'use client'

import { Suspense, useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { MoreHorizontal } from 'lucide-react'
import { grantable, InviteDialog, RolePicker, ROLES, type Role } from '@/components/settings/invite'
import { Avatar } from '@/components/ui/avatar'
import { Button, buttonClass } from '@/components/ui/button'
import { Confirm, Dialog } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { Menu, MenuItem } from '@/components/ui/menu'
import { Chip, Empty, List, Page, SkeletonList } from '@/components/ui/page'
import { useAuth } from '@/hooks/use-auth'
import { useOrganization } from '@/hooks/use-organization'
import { usePermissions } from '@/hooks/use-permissions'
import { api } from '@/lib/api'
import { formatDay } from '@/lib/format'
import { notify } from '@/lib/notify'
import { play } from '@/lib/sound'
import { createClient } from '@/lib/supabase/client'

interface Member {
  user_id: string
  role: Role
  full_name: string | null
  email: string
  avatar_url: string | null
}
interface Invitation {
  id: string
  email: string
  role: Role
  expires_at: string
  expired: boolean
}
interface Work {
  people: Record<string, number>
  assistant: number
}
const RANK: Role[] = ['OWNER', 'ADMIN', 'MANAGER', 'AGENT', 'VIEWER']

export default function TeamPage() {
  return (
    <Suspense>
      <Team />
    </Suspense>
  )
}

function Team() {
  const { user } = useAuth()
  const { activeOrganization } = useOrganization()
  const { isAdmin, role } = usePermissions()
  const me = role as Role
  const id = activeOrganization?.id
  const [members, setMembers] = useState<Member[] | null>(null)
  const [invitations, setInvitations] = useState<Invitation[]>([])
  const [code, setCode] = useState('')
  const [failed, setFailed] = useState(false)
  const [inviting, setInviting] = useState(false)
  const [editing, setEditing] = useState<(Member & { next: Role }) | null>(null)
  const [asking, setAsking] = useState<{ member: Member } | { code: true } | null>(null)
  const [busy, setBusy] = useState(false)
  const [work, setWork] = useState<Work>({ people: {}, assistant: 0 })
  const [helper, setHelper] = useState<{ ready: boolean; answering: boolean; settings: { enabled: boolean } | null } | null>(null)

  const load = useCallback(async () => {
    if (!id) return
    setFailed(false)
    try {
      const [m, i, c] = await Promise.all([
        api('/api/organization/members', id),
        isAdmin ? api('/api/organization/invitations', id).catch(() => null) : null,
        isAdmin ? api('/api/organization/access-code', id).catch(() => null) : null,
      ])
      setMembers([...m.members].sort((a: Member, b: Member) => RANK.indexOf(a.role) - RANK.indexOf(b.role) || (a.full_name ?? a.email).localeCompare(b.full_name ?? b.email)))
      setInvitations(i?.invitations ?? [])
      setCode(c?.access_code ?? '')
    } catch {
      setFailed(true)
    }
  }, [id, isAdmin])
  useEffect(() => void load(), [load])
  // A link elsewhere in the app opens the invitation
  const wanted = useSearchParams().has('inviter')
  useEffect(() => {
    if (!wanted || !isAdmin) return
    window.history.replaceState(null, '', location.pathname)
    setInviting(true)
  }, [wanted, isAdmin])
  useEffect(() => {
    if (!id) return
    void api('/api/assistant', id).then(setHelper).catch(() => {})
    void createClient()
      .from('conversations')
      .select('assigned_user_id, assistant_assigned')
      .eq('organization_id', id)
      .neq('status', 'closed')
      .or('assigned_user_id.not.is.null,assistant_assigned.is.true')
      .limit(1000)
      .then(({ data }) => {
        const people: Work['people'] = {}
        for (const c of data ?? []) if (c.assigned_user_id) people[c.assigned_user_id] = (people[c.assigned_user_id] ?? 0) + 1
        setWork({ people, assistant: (data ?? []).filter((c) => c.assistant_assigned).length })
      })
  }, [id])

  const run = async (job: () => Promise<unknown>, sound: 'success' | 'off' = 'success') => {
    setBusy(true)
    try {
      await job()
      play(sound)
      setEditing(null)
      setAsking(null)
      await load()
    } catch (e: any) {
      notify.failed(e.message)
    } finally {
      setBusy(false)
    }
  }
  const nameOf = (m: Member) => m.full_name || m.email.split('@')[0]
  const again = (i: Invitation) =>
    run(async () => {
      const r = await api('/api/organization/invitations', id, { body: { resendId: i.id } })
      if (r.emailSent) return notify.done('Invitation renvoyée', i.email)
      await navigator.clipboard.writeText(r.link)
      notify.info('Nouveau lien copié', 'L’e-mail n’est pas parti : envoyez ce lien vous-même.')
    })

  /** Conversations in their hands, one tap away */
  const handling = (who: string, count: number) =>
    count > 0 && (
      <Link href={`/dashboard/inbox?who=${who}`} title="Voir ses conversations" className="press flex h-7 shrink-0 items-center gap-1.5 rounded-full bg-secondary px-2.5 text-[12.5px] font-medium tabular-nums">
        <Icon name="inbox" size={15} /> {count}
      </Link>
    )
  return (
    <Page title="Équipe" width="narrow" actions={isAdmin && members && <Button onClick={() => setInviting(true)}>Inviter</Button>}>
      {failed ? (
        <Empty icon="warning" title="Équipe indisponible" action={<Button onClick={() => void load()}>Réessayer</Button>} />
      ) : !members ? (
        <SkeletonList rows={3} />
      ) : (
        <>
          <List>
            {members.map((m) => {
              const mine = m.user_id === user?.id
              const free = isAdmin && !mine && (me === 'OWNER' ? m.role !== 'OWNER' : grantable(me).includes(m.role))
              return (
                <div key={m.user_id} className="flex min-h-[68px] items-center gap-3.5 px-4 py-2.5">
                  <Avatar name={nameOf(m)} src={m.avatar_url} size={42} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14.5px] font-medium">{nameOf(m)}{mine && <span className="font-normal text-muted-foreground"> (vous)</span>}</span>
                    <span className="block truncate text-[13px] text-muted-foreground">{ROLES[m.role].title}<span className="max-sm:hidden"> · {m.email}</span></span>
                  </span>
                  {handling(m.user_id, work.people[m.user_id] ?? 0)}
                  {free && (
                    <Menu trigger={<Button variant="ghost" size="icon-sm" aria-label={`Options de ${nameOf(m)}`} className="-mr-1.5"><MoreHorizontal className="size-5" /></Button>}>
                      <MenuItem onClick={() => setEditing({ ...m, next: m.role })}><Icon name="shield" size={18} />Changer le rôle</MenuItem>
                      <MenuItem danger onClick={() => setAsking({ member: m })}><Icon name="trash" size={18} />Retirer de l’équipe</MenuItem>
                    </Menu>
                  )}
                </div>
              )
            })}
            <div className="flex min-h-[68px] items-center gap-3.5 px-4 py-2.5">
              <span className="flex size-[42px] shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground"><Icon name="assistant" size={25} /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14.5px] font-medium">Assistant</span>
                <span className="block truncate text-[13px] text-muted-foreground">{!helper ? 'Répond à votre place' : !helper.ready ? 'Pas encore réglé' : helper.answering ? 'Répond aux nouveaux messages' : helper.settings?.enabled ? 'Répond après la fermeture' : 'Répond quand on lui confie une conversation'}</span>
              </span>
              {handling('assistant', work.assistant)}
              {isAdmin && <Link href="/dashboard/assistant" className={buttonClass('ghost', 'sm')}>{helper && !helper.ready ? 'Régler' : 'Ouvrir'}</Link>}
            </div>
          </List>
          {invitations.length > 0 && (
            <List title="Invitations en attente">
              {invitations.map((i) => (
                <div key={i.id} className="flex min-h-[60px] items-center gap-3.5 px-4 py-2.5">
                  <Icon name="hourglass" size={22} />
                  <span className="min-w-0 flex-1"><span className="block truncate text-[14.5px] font-medium">{i.email}</span><span className="block text-[13px] text-muted-foreground">{ROLES[i.role].title}, {i.expired ? 'lien expiré' : `jusqu’au ${formatDay(i.expires_at)}`}</span></span>
                  {i.expired && <Chip tone="amber">Expirée</Chip>}
                  <Menu trigger={<Button variant="ghost" size="icon-sm" aria-label={`Options de ${i.email}`} className="-mr-1.5"><MoreHorizontal className="size-5" /></Button>}>
                    <MenuItem onClick={() => void again(i)}><Icon name="send" size={18} />Renvoyer</MenuItem>
                    <MenuItem danger onClick={() => void run(() => api('/api/organization/invitations', id, { method: 'DELETE', body: { id: i.id } }), 'off')}><Icon name="trash" size={18} />Annuler l’invitation</MenuItem>
                  </Menu>
                </div>
              ))}
            </List>
          )}
          {isAdmin && code && (
            <List title="Code d’équipe" footer="Toute personne qui a ce code entre comme conseiller. Changez-le s’il a circulé.">
              <div className="flex min-h-14 items-center gap-2 px-4 py-2.5">
                <span className="min-w-0 flex-1 truncate text-[16px] font-semibold tabular-nums tracking-[0.14em]">{code.match(/.{1,4}/g)?.join(' ')}</span>
                <Button variant="ghost" size="icon-sm" aria-label="Changer le code" onClick={() => setAsking({ code: true })}><Icon name="refresh" size={19} /></Button>
                <Button variant="ghost" size="icon-sm" aria-label="Copier le code" onClick={() => { void navigator.clipboard.writeText(code); notify.info('Code copié') }}><Icon name="copy" size={19} /></Button>
              </div>
            </List>
          )}
        </>
      )}
      {id && <InviteDialog open={inviting} onOpenChange={setInviting} me={me} organizationId={id} onDone={() => void load()} />}
      <Dialog open={Boolean(editing)} onOpenChange={() => setEditing(null)} title={editing ? nameOf(editing) : ''} footer={<Button loading={busy} disabled={editing?.next === editing?.role} onClick={() => void run(() => api('/api/organization/members', id, { method: 'PATCH', body: { targetUserId: editing!.user_id, role: editing!.next } }))}>Enregistrer</Button>}>
        {editing && <RolePicker me={me} value={editing.next} onChange={(next) => setEditing({ ...editing, next })} />}
      </Dialog>
      <Confirm
        open={Boolean(asking)}
        onOpenChange={() => setAsking(null)}
        title={asking && 'member' in asking ? `Retirer ${nameOf(asking.member)} ?` : 'Changer le code ?'}
        description={asking && 'member' in asking ? 'Cette personne n’aura plus accès à cet espace. Ses conversations redeviennent libres.' : 'L’ancien code ne marchera plus. L’équipe actuelle ne change pas.'}
        action={asking && 'member' in asking ? 'Retirer' : 'Changer'}
        loading={busy}
        onConfirm={() => void run(async () => {
          if (asking && 'member' in asking) return api('/api/organization/members', id, { method: 'DELETE', body: { targetUserId: asking.member.user_id } })
          setCode((await api('/api/organization/access-code', id, { method: 'POST' })).access_code)
        }, 'off')}
      />
    </Page>
  )
}
