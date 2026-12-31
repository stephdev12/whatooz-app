'use client'

import { useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Field } from '@/components/ui/label'
import { api } from '@/lib/api'
import { formatPhone, plural } from '@/lib/format'
import { notify } from '@/lib/notify'
import { international } from '@/lib/phone'
import { play } from '@/lib/sound'
import { cn } from '@/lib/utils'
import { parseContacts, type Row } from './parse'

/** Brings in an address book: drop the file, check, done. */
export function ImportContacts({ organizationId, open, onOpenChange, countryCode, tags, onDone }: { organizationId: string; open: boolean; onOpenChange: (open: boolean) => void; countryCode: string; tags: string[]; onDone: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [rows, setRows] = useState<Row[] | null>(null)
  const [code, setCode] = useState(countryCode)
  const [tag, setTag] = useState('')
  const [over, setOver] = useState(false)
  const [busy, setBusy] = useState(false)

  const read = async (file?: File | null) => {
    if (!file) return
    const buffer = await file.arrayBuffer()
    let text = new TextDecoder().decode(buffer)
    // Excel on Windows still writes the old encoding
    if (text.includes('\ufffd')) text = new TextDecoder('windows-1252').decode(buffer)
    const found = parseContacts(text)
    if (input.current) input.current.value = ''
    if (!found.length) return notify.failed('Aucun numéro trouvé', 'Le fichier doit contenir une colonne avec les numéros.')
    if (found.length > 5000) return notify.failed('Fichier trop grand', 'Importez 5 000 contacts à la fois.')
    play('drop')
    setRows(found)
  }
  const { ready, local, bad } = useMemo(() => {
    const seen = new Map<string, Row>()
    let local = 0
    let bad = 0
    for (const r of rows ?? []) {
      const phone = international(r.phone, code)
      if (code ? phone !== r.phone.replace(/\D/g, '').replace(/^00/, '') : r.phone.replace(/\D/g, '').length <= 10 && !/^(\+|00)/.test(r.phone.trim())) local++
      if (phone.length < 10 || phone.length > 15) bad++
      else seen.set(phone, { ...r, phone })
    }
    return { ready: [...seen.values()], local, bad }
  }, [rows, code])

  const close = (next: boolean) => {
    onOpenChange(next)
    if (!next) setTimeout(() => { setRows(null); setTag('') }, 300)
  }
  const save = async () => {
    setBusy(true)
    try {
      const r = await api('/api/contacts', organizationId, { body: { contacts: ready, tag: tag.trim() || undefined } })
      notify.done(r.added ? `${plural(r.added, 'contact ajouté', 'contacts ajoutés')}` : 'Contacts à jour', r.updated ? `${plural(r.updated, 'déjà connu', 'déjà connus')}, mis à jour.` : undefined)
      close(false)
      onDone()
    } catch (e: any) {
      notify.failed(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={close}
      title={rows ? plural(ready.length, 'contact') : 'Importer des contacts'}
      description={rows ? undefined : 'Un tableau Excel enregistré en CSV, ou les contacts de votre téléphone (.vcf).'}
      footer={
        rows && (
          <>
            <Button variant="secondary" onClick={() => setRows(null)}>Autre fichier</Button>
            <Button loading={busy} disabled={!ready.length} onClick={() => void save()}>Importer</Button>
          </>
        )
      }
    >
      <input ref={input} type="file" accept=".csv,.vcf,.txt,.tsv,text/csv,text/vcard" className="sr-only" tabIndex={-1} aria-label="Fichier de contacts" onChange={(e) => void read(e.target.files?.[0])} />
      {!rows ? (
        <button
          type="button"
          onClick={() => input.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setOver(true) }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); void read(e.dataTransfer.files[0]) }}
          className={cn('press flex h-44 w-full flex-col items-center justify-center gap-2.5 rounded-2xl border-2 border-dashed text-[14px] font-medium transition-colors', over ? 'border-primary bg-accent' : 'border-foreground/12 hover:bg-muted')}
        >
          <Icon name="upload" tone="green" size={34} />
          Choisir ou déposer un fichier
        </button>
      ) : (
        <div className="animate-in-up space-y-4">
          <ul className="overflow-hidden rounded-2xl bg-muted px-3.5 text-[13.5px]">
            {ready.slice(0, 4).map((r) => (
              <li key={r.phone} className="flex justify-between gap-4 border-b border-border py-2.5 last:border-0"><span className="truncate font-medium">{r.name || 'Sans nom'}</span><span className="shrink-0 tabular-nums text-muted-foreground">{formatPhone(r.phone)}</span></li>
            ))}
            {!ready.length && <li className="py-4 text-center text-muted-foreground">Aucun numéro valable.</li>}
          </ul>
          {bad > 0 && <p className="text-[13px] text-muted-foreground">{plural(bad, 'numéro incomplet', 'numéros incomplets')}, laissé{bad > 1 && 's'} de côté.</p>}
          {(local > 0 || !code) && (
            <Field label="Indicatif des numéros locaux" hint="Ajouté aux numéros écrits sans pays.">
              <Input inputMode="numeric" value={code && `+${code}`} placeholder="+237" onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 4))} className="w-28" />
            </Field>
          )}
          <Field label="Étiquette, facultatif">
            <Input list="contact-tags" value={tag} maxLength={40} placeholder="Salon de décembre" onChange={(e) => setTag(e.target.value)} />
          </Field>
          <datalist id="contact-tags">{tags.map((t) => <option key={t} value={t} />)}</datalist>
        </div>
      )}
    </Dialog>
  )
}
