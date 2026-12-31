'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTheme } from 'next-themes'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { FileField } from '@/components/ui/file-field'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Field } from '@/components/ui/label'
import { List, Page, Row } from '@/components/ui/page'
import { Segmented } from '@/components/ui/segmented'
import { Switch } from '@/components/ui/switch'
import { useAuth } from '@/hooks/use-auth'
import { useLoaded } from '@/hooks/use-loaded'
import { useOrganization } from '@/hooks/use-organization'
import { usePermissions } from '@/hooks/use-permissions'
import { isPlatformAdmin } from '@/lib/admin'
import { api } from '@/lib/api'
import { formatPhone, plural } from '@/lib/format'
import { notify } from '@/lib/notify'
import { play, setSoundsEnabled, soundsEnabled } from '@/lib/sound'
import { createClient } from '@/lib/supabase/client'

type Edit = 'profile' | 'password' | 'space' | null

export default function SettingsPage() {
  const { user, signOut } = useAuth()
  const { activeOrganization, refreshOrganizations } = useOrganization()
  const { isAdmin } = usePermissions()
  const router = useRouter()
  const id = activeOrganization?.id
  const [edit, setEdit] = useState<Edit>(null)
  const [profile, setProfile] = useState<{ full_name: string; avatar_url: string | null } | null>(null)

  useEffect(() => {
    if (user) void createClient().from('profiles').select('full_name, avatar_url').eq('user_id', user.id).maybeSingle().then(({ data }) => setProfile(data ?? { full_name: '', avatar_url: null }))
  }, [user])
  const facts = useLoaded(
    `settings-${id}`,
    async () => {
      if (!id) return null
      const [numbers, members, plan] = await Promise.all([api('/api/whatsapp/numbers', id).catch(() => null), api('/api/organization/members', id).catch(() => null), api('/api/billing/status', id).catch(() => null)])
      const list = numbers?.numbers ?? []
      return {
        number: !numbers ? '' : !list.length ? 'À relier' : list.length > 1 ? plural(list.length, 'numéro') : formatPhone(list[0].display_phone_number),
        team: members ? plural(members.members.length, 'personne') : '',
        plan: !plan ? '' : plan.locked ? 'Essai terminé' : plan.status === 'trialing' ? `Essai, ${plural(plan.daysLeft ?? 0, 'jour')}` : plan.planName,
      }
    },
    null
  )

  return (
    <Page title="Réglages" width="narrow">
      <List>
        <Row
          lead={<Avatar name={profile?.full_name || user?.email} src={profile?.avatar_url} size={52} />}
          title={<span className="text-[17px] font-semibold">{profile?.full_name || 'Votre nom'}</span>}
          detail={user?.email}
          onClick={() => setEdit('profile')}
          className="py-3.5"
        />
        <Row icon="lock" title="Mot de passe" onClick={() => setEdit('password')} />
      </List>

      <List title={activeOrganization?.name}>
        {isAdmin && <Row icon="building" tone="orange" title="Nom et logo" onClick={() => setEdit('space')} />}
        <Row icon="phone" tone="green" title="Numéros WhatsApp" value={facts?.number} href="/dashboard/settings/numbers" />
        <Row icon="team" tone="blue" title="Équipe" value={facts?.team} href="/dashboard/team" />
        <Row icon="widget" tone="teal" title="Boutique en ligne" href="/dashboard/settings/shop" />
        <Row icon="plan" tone="amber" title="Forfait" value={facts?.plan} href="/dashboard/settings/billing" />
      </List>

      <Device />

      <List>
        {isPlatformAdmin(user?.email) && <Row icon="admin" tone="violet" title="Administration" href="/dashboard/admin" />}
        <Row icon="logout" title="Se déconnecter" chevron={false} onClick={() => void signOut().then(() => router.replace('/login'))} />
      </List>
      <p className="text-center text-[13px] text-muted-foreground"><a className="hover:text-foreground" href="/privacy">Confidentialité</a> · <a className="hover:text-foreground" href="/terms">Conditions</a></p>

      {profile && user && (
        <EditDialog
          open={edit === 'profile'}
          onClose={() => setEdit(null)}
          title="Profil"
          kind="profile"
          name={profile.full_name}
          image={profile.avatar_url}
          onSave={async (full_name, avatar_url) => {
            const { error } = await createClient().from('profiles').update({ full_name, avatar_url }).eq('user_id', user.id)
            if (error) throw error
            setProfile({ full_name, avatar_url })
          }}
        />
      )}
      {activeOrganization && (
        <EditDialog
          open={edit === 'space'}
          onClose={() => setEdit(null)}
          title="Espace"
          kind="space"
          name={activeOrganization.name}
          image={activeOrganization.logo_url ?? null}
          onSave={async (name, logo_url) => {
            const { data, error } = await createClient().from('organizations').update({ name, logo_url }).eq('id', activeOrganization.id).select('id')
            if (error || !data.length) throw error ?? new Error()
            await refreshOrganizations()
          }}
        />
      )}
      <PasswordDialog open={edit === 'password'} email={user?.email} onClose={() => setEdit(null)} />
    </Page>
  )
}

/** Choices kept on this device: they apply at once. */
function Device() {
  const { theme, setTheme } = useTheme()
  const [ready, setReady] = useState(false)
  const [sounds, setSounds] = useState(true)
  const [notices, setNotices] = useState<NotificationPermission | 'none'>('none')
  useEffect(() => {
    setReady(true)
    setSounds(soundsEnabled())
    if (typeof Notification !== 'undefined') setNotices(Notification.permission)
  }, [])

  const allow = async () => {
    const answer = await Notification.requestPermission()
    setNotices(answer)
    if (answer === 'granted') notify.done('Notifications activées')
    else if (answer === 'denied') notify.info('Votre navigateur les bloque', 'Autorisez Whatooz dans les réglages du site, à côté de l’adresse.')
  }
  return (
    <List title="Cet appareil">
      <Row icon="palette" tone="violet" title="Thème">
        {ready && <Segmented label="Thème" options={[{ value: 'system', label: 'Auto' }, { value: 'light', label: 'Clair' }, { value: 'dark', label: 'Sombre' }]} value={theme ?? 'system'} onChange={setTheme} />}
      </Row>
      <Row icon="sound" tone="rose" title="Sons">
        <Switch ariaLabel="Sons" checked={sounds} onCheckedChange={(on) => { setSoundsEnabled(on); setSounds(on); if (on) play('success') }} />
      </Row>
      {notices !== 'none' && (
        <Row icon="bell" tone="orange" title="Notifications" detail={notices === 'denied' ? 'Bloquées par votre navigateur' : undefined} value={notices === 'granted' ? 'Activées' : undefined}>
          {notices === 'default' && <Button size="sm" variant="secondary" onClick={() => void allow()}>Activer</Button>}
        </Row>
      )}
    </List>
  )
}

function EditDialog({ open, onClose, title, kind, name, image, onSave }: { open: boolean; onClose: () => void; title: string; kind: 'profile' | 'space'; name: string; image: string | null; onSave: (name: string, image: string | null) => Promise<void> }) {
  const [value, setValue] = useState({ name, image })
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (open) setValue({ name, image })
  }, [open, name, image])
  const save = async () => {
    setBusy(true)
    try {
      await onSave(value.name.trim(), value.image || null)
      notify.done('Enregistré')
      onClose()
    } catch {
      notify.failed('Non enregistré. Réessayez.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open={open} onOpenChange={onClose} title={title} className="max-w-sm" footer={<Button form={`edit-${kind}`} type="submit" loading={busy} disabled={!value.name.trim()}>Enregistrer</Button>}>
      <form id={`edit-${kind}`} className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <FileField kind="image" value={value.image} onChange={(url) => setValue((v) => ({ ...v, image: url || null }))} className="mx-auto w-28 [&>button:first-of-type]:size-28 [&>button:first-of-type]:rounded-3xl [&_img]:size-28 [&_span]:hidden" />
        <Field label="Nom"><Input autoFocus maxLength={80} value={value.name} onChange={(e) => setValue((v) => ({ ...v, name: e.target.value }))} /></Field>
      </form>
    </Dialog>
  )
}

function PasswordDialog({ open, email, onClose }: { open: boolean; email?: string; onClose: () => void }) {
  const [old, setOld] = useState('')
  const [next, setNext] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    setOld('')
    setNext('')
    setError('')
  }, [open])
  const save = async () => {
    setBusy(true)
    setError('')
    const db = createClient()
    const known = await db.auth.signInWithPassword({ email: email!, password: old })
    const changed = known.error ? null : await db.auth.updateUser({ password: next })
    setBusy(false)
    if (known.error) return setError('Le mot de passe actuel n’est pas le bon.')
    if (changed?.error) return setError(/different/i.test(changed.error.message) ? 'Choisissez un mot de passe différent de l’actuel.' : 'Mot de passe refusé : choisissez-en un plus long.')
    notify.done('Mot de passe changé')
    onClose()
  }
  return (
    <Dialog open={open} onOpenChange={onClose} title="Mot de passe" className="max-w-sm" footer={<Button form="edit-password" type="submit" loading={busy} disabled={!old || next.length < 8}>Changer</Button>}>
      <form id="edit-password" className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <input type="email" autoComplete="username" value={email ?? ''} readOnly hidden />
        <Field label="Actuel"><Input autoFocus type="password" autoComplete="current-password" value={old} onChange={(e) => setOld(e.target.value)} /></Field>
        <Field label="Nouveau" hint="Huit caractères au moins." error={error || null}><Input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></Field>
      </form>
    </Dialog>
  )
}
