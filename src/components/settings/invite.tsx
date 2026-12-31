'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Field } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { api } from '@/lib/api'
import { notify } from '@/lib/notify'
import { cn } from '@/lib/utils'
import { play } from '@/lib/sound'

export type Role = 'OWNER' | 'ADMIN' | 'MANAGER' | 'AGENT' | 'VIEWER'
export const ROLES: Record<Role, { title: string; can: string }> = {
  OWNER: { title: 'Propriétaire', can: 'Tout, y compris l’espace lui-même.' },
  ADMIN: { title: 'Administrateur', can: 'Tout, avec l’équipe, les numéros et l’argent.' },
  MANAGER: { title: 'Responsable', can: 'Messages, diffusions, automatisations et ventes.' },
  AGENT: { title: 'Conseiller', can: 'Répond aux clients et suit les commandes.' },
  VIEWER: { title: 'Lecteur', can: 'Regarde, sans rien modifier.' },
}
/** Same rules as the server: nobody grants a role as high as their own, except the owner. */
export const grantable = (me: Role): Role[] => (me === 'OWNER' ? ['ADMIN', 'MANAGER', 'AGENT', 'VIEWER'] : me === 'ADMIN' ? ['MANAGER', 'AGENT', 'VIEWER'] : [])

export function RolePicker({ me, value, onChange }: { me: Role; value: Role; onChange: (role: Role) => void }) {
  return (
    <div role="radiogroup" aria-label="Rôle" className="overflow-hidden rounded-2xl bg-muted/60">
      {grantable(me).map((r) => (
        <button key={r} type="button" role="radio" aria-checked={value === r} onClick={() => { play('on'); onChange(r) }} className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-muted">
          <span className="min-w-0 flex-1"><span className="block text-[14px] font-medium">{ROLES[r].title}</span><span className="block text-[12.5px] text-muted-foreground">{ROLES[r].can}</span></span>
          <span className={cn('flex size-5 items-center justify-center rounded-full ring-1 ring-inset ring-foreground/20 transition-colors', value === r && 'bg-primary ring-primary')}><span className={cn('size-2 rounded-full bg-primary-foreground transition-transform duration-150 ease-out', value !== r && 'scale-0')} /></span>
        </button>
      ))}
    </div>
  )
}

export function InviteDialog({ open, onOpenChange, me, organizationId, onDone }: { open: boolean; onOpenChange: (open: boolean) => void; me: Role; organizationId: string; onDone: () => void }) {
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role>('AGENT')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [link, setLink] = useState<string | null>(null)
  useEffect(() => {
    if (!open) return
    setEmail('')
    setRole('AGENT')
    setMessage('')
    setLink(null)
  }, [open])

  const send = async () => {
    setBusy(true)
    try {
      const r = await api('/api/organization/invitations', organizationId, { body: { email: email.trim(), role, message: message.trim() || undefined } })
      onDone()
      if (r.emailSent) {
        play('send')
        notify.done('Invitation envoyée', email.trim())
        onOpenChange(false)
      } else setLink(r.link)
    } catch (e: any) {
      notify.failed(e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={link ? 'Partagez ce lien' : 'Inviter'}
      description={link ? `L’e-mail n’est pas parti. Envoyez ce lien à ${email} : il marche 7 jours, pour cette adresse seulement.` : undefined}
      footer={link ? <Button onClick={() => { void navigator.clipboard.writeText(link); notify.info('Lien copié'); onOpenChange(false) }}><Icon name="copy" size={18} />Copier le lien</Button> : <Button form="invite" type="submit" loading={busy} disabled={!/^\S+@\S+\.\S{2,}$/.test(email.trim())}>Envoyer l’invitation</Button>}
    >
      {link ? (
        <p className="break-all rounded-2xl bg-muted px-4 py-3 text-[13.5px]">{link}</p>
      ) : (
        <form id="invite" className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void send() }}>
          <Field label="E-mail"><Input autoFocus type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="prenom@entreprise.com" /></Field>
          <RolePicker me={me} value={role} onChange={setRole} />
          <Field label="Un mot pour l’accueillir (facultatif)"><Textarea rows={2} maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Bienvenue ! Tu réponds aux clients du matin." /></Field>
        </form>
      )}
    </Dialog>
  )
}
