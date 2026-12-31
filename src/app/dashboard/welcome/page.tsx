'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AnimatePresence, motion } from 'framer-motion'
import { Check } from 'lucide-react'
import { ROLES, type Role } from '@/components/settings/invite'
import { LinkPanel, useLinkNumber } from '@/components/settings/link-whatsapp'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Card } from '@/components/ui/page'
import { Segmented } from '@/components/ui/segmented'
import { WhatoozLogo } from '@/components/ui/whatooz-logo'
import { useOrganization } from '@/hooks/use-organization'
import { api } from '@/lib/api'
import { notify } from '@/lib/notify'
import { play } from '@/lib/sound'

const TITLES = ['Reliez votre WhatsApp', 'Qui répond avec vous ?']

/** Right after the workspace is created: the number, then the team. Both can wait. */
export default function WelcomePage() {
  const { activeOrganization } = useOrganization()
  const router = useRouter()
  const [step, setStep] = useState(0)
  const id = activeOrganization?.id
  const next = useCallback(() => setStep(1), [])
  const link = useLinkNumber({ organizationId: id, organizationName: activeOrganization?.name, onLinked: next })
  const leave = () => {
    play('success')
    router.push('/dashboard')
  }

  return (
    <div className="flex h-full flex-col items-center overflow-y-auto px-5 py-8">
      <WhatoozLogo size="lg" className="justify-center" />
      <div className="mt-6 flex gap-1.5" role="img" aria-label={`Étape ${step + 1} sur 2`}>
        {TITLES.map((t, i) => (
          <motion.span key={t} animate={{ width: i === step ? 22 : 7, opacity: i <= step ? 1 : 0.25 }} transition={{ type: 'spring', duration: 0.4, bounce: 0 }} className="h-[7px] rounded-full bg-foreground" />
        ))}
      </div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={step} initial={{ opacity: 0, x: 28 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -28 }} transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }} className="mt-7 w-full max-w-md">
          <h1 className="mb-6 text-center text-[26px] font-semibold leading-tight">{TITLES[step]}</h1>
          {step === 0 ? <LinkPanel link={link} /> : id && <Team organizationId={id} />}
          <div className="mt-4 flex justify-center">
            {step === 0 ? (
              <Button variant="ghost" onClick={next}>Plus tard</Button>
            ) : (
              <Button size="lg" className="w-full" onClick={leave}>Commencer</Button>
            )}
          </div>
        </motion.div>
      </AnimatePresence>
      {link.dialogs}
    </div>
  )
}

function Team({ organizationId }: { organizationId: string }) {
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role>('AGENT')
  const [busy, setBusy] = useState(false)
  const [invited, setInvited] = useState<{ email: string; role: Role; link?: string }[]>([])
  const [code, setCode] = useState('')
  useEffect(() => void api('/api/organization/access-code', organizationId).then((d) => setCode(d.access_code ?? '')).catch(() => {}), [organizationId])

  const invite = async () => {
    const to = email.trim()
    setBusy(true)
    try {
      const r = await api('/api/organization/invitations', organizationId, { body: { email: to, role } })
      play('send')
      setInvited((all) => [{ email: to, role, link: r.emailSent ? undefined : r.link }, ...all])
      setEmail('')
    } catch (e: any) {
      notify.failed(e.message)
    } finally {
      setBusy(false)
    }
  }
  const copy = (text: string, done: string) => {
    void navigator.clipboard.writeText(text)
    notify.info(done)
  }
  return (
    <Card className="p-5 sm:p-6">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void invite() }}>
        <div className="flex gap-2">
          <Input type="email" aria-label="E-mail" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="prenom@entreprise.com" />
          <Button type="submit" loading={busy} disabled={!/^\S+@\S+\.\S{2,}$/.test(email.trim())}>Inviter</Button>
        </div>
        <Segmented<Role> label="Rôle" value={role} onChange={setRole} options={(['AGENT', 'MANAGER', 'ADMIN'] as Role[]).map((r) => ({ value: r, label: ROLES[r].title }))} />
        <p className="px-1 text-[13px] text-muted-foreground">{ROLES[role].can}</p>
      </form>
      <ul className="mt-4 space-y-1">
        <AnimatePresence initial={false}>
          {invited.map((i) => (
            <motion.li key={i.email} layout initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} transition={{ type: 'spring', duration: 0.35, bounce: 0 }} className="flex h-12 items-center gap-3">
              <Avatar name={i.email} size={32} />
              <span className="min-w-0 flex-1 truncate text-[14px]">{i.email}</span>
              {i.link ? <Button size="sm" variant="secondary" onClick={() => copy(i.link!, 'Lien copié')}><Icon name="copy" size={16} />Lien</Button> : <Check className="size-4.5 text-success" aria-label="Invitation envoyée" />}
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
      {code && (
        <button type="button" onClick={() => copy(code, 'Code copié')} className="press mt-2 flex w-full items-center gap-3 rounded-2xl bg-muted px-4 py-3 text-left">
          <Icon name="key" tone="amber" size={22} />
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] text-muted-foreground">Ou partagez ce code d’équipe</span>
            <span className="block truncate text-[15px] font-semibold tabular-nums tracking-[0.12em]">{code.match(/.{1,4}/g)?.join(' ')}</span>
          </span>
          <Icon name="copy" size={18} />
        </button>
      )}
    </Card>
  )
}
