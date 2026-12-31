'use client'

import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Field } from '@/components/ui/label'
import { api } from '@/lib/api'
import { notify } from '@/lib/notify'
import { play } from '@/lib/sound'
import { cn } from '@/lib/utils'
import { isLive, readCode } from '@/lib/whatsapp/flows/code'

/** The form in WhatsApp's own format: read it, change it, paste another one. */
export function CodeEditor({ code, open, canEdit, onOpenChange, onApply }: { code: string; open: boolean; canEdit: boolean; onOpenChange: (open: boolean) => void; onApply: (json: any) => void }) {
  const [text, setText] = useState(code)
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => {
    if (!open) return
    setText(code)
    setProblem(null)
  }, [open, code])
  const apply = () => {
    try {
      onApply(readCode(text))
      play('success')
      onOpenChange(false)
    } catch (e: any) {
      play('error')
      setProblem(e.message)
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Code du formulaire"
      description="Le format de WhatsApp (Flow JSON)."
      className="sm:max-w-3xl"
      footer={
        <>
          <Button variant="secondary" onClick={() => navigator.clipboard.writeText(text).then(() => notify.done('Code copié'), () => notify.failed('Copie impossible'))}>Copier</Button>
          {canEdit && <Button disabled={text === code} onClick={apply}>Appliquer</Button>}
        </>
      }
    >
      <textarea
        value={text}
        readOnly={!canEdit}
        spellCheck={false}
        aria-label="Code"
        aria-invalid={Boolean(problem)}
        onChange={(e) => {
          setText(e.target.value)
          setProblem(null)
        }}
        className={cn('block h-[min(52dvh,480px)] w-full resize-none rounded-2xl bg-input p-4 font-mono text-[12.5px] leading-relaxed outline-none', problem && 'ring-2 ring-destructive/60')}
      />
      <p role="alert" className="mt-2 min-h-5 text-[13px] text-destructive">{problem}</p>
    </Dialog>
  )
}

/** What replaces the pages when only the code can say it all */
export function CodeForm({ json, formId, organizationId, canEdit, onOpen }: { json: any; formId: string; organizationId: string; canEdit: boolean; onOpen: () => void }) {
  return (
    <div className="space-y-3">
      <section className="rounded-3xl bg-card p-5 shadow-card">
        <div className="flex items-center gap-3">
          <Icon name="code" tone="violet" size={34} />
          <div className="min-w-0 flex-1">
            <h2 className="text-[15.5px] font-semibold">Piloté par son code</h2>
            <p className="text-[13.5px] text-muted-foreground">Ce formulaire a des conditions ou des données en direct.</p>
          </div>
        </div>
        <ol className="mt-4 space-y-1.5">
          {json.screens.map((s: any, i: number) => (
            <li key={s.id} className="flex items-center gap-3 rounded-xl bg-secondary/50 px-3.5 py-2.5 text-[14px]">
              <span className="w-4 text-center tabular-nums text-muted-foreground">{i + 1}</span>
              <span className="min-w-0 flex-1 truncate">{typeof s.title === 'string' && !s.title.includes('${') ? s.title : s.id}</span>
            </li>
          ))}
        </ol>
        <div className="mt-4">
          <Button variant="secondary" className="w-full" onClick={onOpen}>{canEdit ? 'Modifier le code' : 'Voir le code'}</Button>
        </div>
      </section>
      {isLive(json) && canEdit && <LiveData formId={formId} organizationId={organizationId} />}
    </div>
  )
}

function LiveData({ formId, organizationId }: { formId: string; organizationId: string }) {
  const [saved, setSaved] = useState<{ url: string; secret: string | null } | null>(null)
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [state, setState] = useState<{ ok: boolean; text: string } | null>(null)
  const path = `/api/whatsapp/flows/${formId}/endpoint-config`
  const loaded = useRef(false)
  useEffect(() => {
    if (loaded.current) return
    loaded.current = true
    api(path, organizationId).then((c) => {
      setSaved(c)
      setUrl(c.url)
    }, (e) => notify.failed(e.message))
  }, [path, organizationId])
  const save = async () => {
    setBusy(true)
    try {
      const { problem, ...next } = await api(path, organizationId, { method: 'PUT', body: { url } })
      setSaved(next)
      setState({ ok: !problem, text: problem ?? 'Votre serveur répond.' })
      play(problem ? 'error' : 'success')
    } catch (e: any) {
      setState({ ok: false, text: e.message })
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="rounded-3xl bg-card p-5 shadow-card">
      <div className="mb-4 flex items-center gap-3">
        <Icon name="server" tone="blue" size={34} />
        <div className="min-w-0 flex-1">
          <h2 className="text-[15.5px] font-semibold">Données en direct</h2>
          <p className="text-[13.5px] text-muted-foreground">Votre serveur donne les créneaux, les prix, le stock…</p>
        </div>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <Field label="Adresse de votre serveur">
          <Input type="url" inputMode="url" value={url} disabled={!saved} placeholder="https://…" onChange={(e) => { setUrl(e.target.value); setState(null) }} />
        </Field>
        <div className="mt-3 flex items-center gap-3">
          <p role="status" className={cn('min-w-0 flex-1 text-[13px]', state?.ok ? 'text-success' : 'text-destructive')}>{state?.text}</p>
          <Button type="submit" loading={busy} disabled={!url.trim()}>{saved?.url === url.trim() && saved.url ? 'Tester' : 'Enregistrer'}</Button>
        </div>
      </form>
      {saved?.secret && (
        <div className="mt-4 flex items-center gap-2 border-t pt-4">
          <div className="min-w-0 flex-1">
            <p className="text-[13.5px] font-medium">Clé de signature</p>
            <p className="text-[12.5px] text-muted-foreground">Vérifiez avec elle l’en-tête X-Whatooz-Signature.</p>
          </div>
          <Button variant="secondary" size="sm" onClick={() => navigator.clipboard.writeText(saved.secret!).then(() => notify.done('Clé copiée'), () => notify.failed('Copie impossible'))}>Copier</Button>
        </div>
      )}
      <p className="mt-4 text-[13px] leading-relaxed text-muted-foreground">
        Whatooz s’occupe du chiffrement : vous recevez et renvoyez du JSON simple, comme dans la{' '}
        <a href="https://developers.facebook.com/documentation/business-messaging/whatsapp/flows/guides/implementingyourflowendpoint" target="_blank" rel="noopener noreferrer" className="text-foreground underline underline-offset-2">documentation de Meta</a>.
      </p>
    </section>
  )
}
