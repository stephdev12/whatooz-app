'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { AnimatePresence, motion } from 'framer-motion'
import { Check, MoreHorizontal, Plus, X } from 'lucide-react'
import { ImportContacts } from '@/components/contacts/import'
import { ManageTags } from '@/components/contacts/tags'
import { ContactPanel } from '@/components/inbox/contact-panel'
import type { Contact, Tag } from '@/components/inbox/types'
import { SECTIONS } from '@/components/shell/nav'
import { Avatar } from '@/components/ui/avatar'
import { Button, buttonClass } from '@/components/ui/button'
import { Confirm, Dialog, Sheet } from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Field } from '@/components/ui/label'
import { Menu, MenuItem, MenuSeparator } from '@/components/ui/menu'
import { Empty, List, Page, SkeletonList } from '@/components/ui/page'
import { SearchField } from '@/components/ui/search-field'
import { useOrganization } from '@/hooks/use-organization'
import { usePermissions } from '@/hooks/use-permissions'
import { api } from '@/lib/api'
import { downloadCsv } from '@/lib/csv'
import { addressOf, formatDay, formatNumber, formatPhone, plural } from '@/lib/format'
import { notify } from '@/lib/notify'
import { countryCode } from '@/lib/phone'
import { play } from '@/lib/sound'
import { createClient } from '@/lib/supabase/client'
import { cn } from '@/lib/utils'

const PAGE = 50
const FIELDS = 'id, name, phone, email, created_at, marketing_opt_out, contact_tags(tags(id, name, color))'
const toContact = ({ contact_tags, ...c }: any): Contact => ({ ...c, tags: (contact_tags ?? []).map((t: any) => t.tags).filter(Boolean) })
const isNamed = (c: Contact) => Boolean(c.name && addressOf(c.name) !== c.phone)

export default function ContactsPage() {
  const router = useRouter()
  const { activeOrganization } = useOrganization()
  const { isManager, isOperator } = usePermissions()
  const organizationId = activeOrganization?.id ?? ''
  const [items, setItems] = useState<Contact[] | null>(null)
  const [total, setTotal] = useState<number | null>(null)
  const [everyone, setEveryone] = useState<number | null>(null)
  const [tags, setTags] = useState<Tag[]>([])
  const [failed, setFailed] = useState(false)
  const [query, setQuery] = useState('')
  const [tag, setTag] = useState<string | null>(null)
  const [picked, setPicked] = useState<string[]>([])
  const [open, setOpen] = useState<Contact | null>(null)
  const [dialog, setDialog] = useState<'add' | 'import' | 'tags' | 'delete' | null>(null)
  const [busy, setBusy] = useState(false)
  const [code, setCode] = useState('')

  // ── Loading, one page after the other ──
  const run = useRef(0)
  const loading = useRef(false)
  const select = useCallback(
    (from: number, count: number) => {
      const q = query.trim().replace(/[%,()\\*"]/g, '')
      const digits = q.replace(/\D/g, '')
      let request = createClient()
        .from('contacts')
        .select(tag ? `${FIELDS}, picked:contact_tags!inner(tag_id)` : FIELDS, { count: from ? undefined : 'exact' })
        .eq('organization_id', organizationId)
        .order('created_at', { ascending: false })
        .order('id')
        .range(from, from + count - 1)
      if (tag) request = request.eq('picked.tag_id', tag)
      if (q) request = request.or([`name.ilike.%${q}%`, `email.ilike.%${q}%`, digits && `phone.ilike.%${digits}%`].filter(Boolean).join(','))
      return request
    },
    [organizationId, query, tag]
  )
  const load = useCallback(async () => {
    if (!organizationId) return
    const mine = ++run.current
    loading.current = true
    setFailed(false)
    const { data, count, error } = await select(0, PAGE)
    if (mine !== run.current) return
    loading.current = false
    if (error) return setFailed(true)
    setItems(data.map(toContact))
    setTotal(count)
    if (!query.trim() && !tag) setEveryone(count)
  }, [organizationId, query, select, tag])
  useEffect(() => {
    const timer = setTimeout(() => void load(), query ? 200 : 0)
    return () => clearTimeout(timer)
  }, [load, query])
  const more = useCallback(async () => {
    if (loading.current || !items || total === null || items.length >= total) return
    loading.current = true
    const mine = run.current
    const { data } = await select(items.length, PAGE)
    loading.current = false
    if (mine !== run.current || !data) return
    setItems((all) => [...all!, ...data.map(toContact).filter((c: Contact) => !all!.some((x) => x.id === c.id))])
  }, [items, select, total])
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!end.current) return
    const seen = new IntersectionObserver(([e]) => e.isIntersecting && void more(), { rootMargin: '600px' })
    seen.observe(end.current)
    return () => seen.disconnect()
  }, [more])

  const loadTags = useCallback(async () => {
    if (!organizationId) return
    const { data } = await createClient().from('tags').select('id, name, color').eq('organization_id', organizationId).order('name')
    setTags(data ?? [])
  }, [organizationId])
  useEffect(() => {
    void loadTags()
    if (!organizationId) return
    // Numbers written without a country are most likely from the shop's own
    void api('/api/whatsapp/numbers', organizationId).then(({ numbers }) => setCode(countryCode(numbers[0]?.display_phone_number)), () => {})
  }, [loadTags, organizationId])

  const refreshOne = async (id: string) => {
    const { data } = await createClient().from('contacts').select(FIELDS).eq('id', id).maybeSingle()
    if (data) setItems((all) => all && all.map((c) => (c.id === id ? toContact(data) : c)))
    void loadTags()
  }
  const toggle = (id: string) => setPicked((all) => (all.includes(id) ? all.filter((x) => x !== id) : [...all, id]))
  const label = async (t: Tag) => {
    // Everyone already has it: take it off
    const has = picked.every((id) => items?.find((c) => c.id === id)?.tags.some((x) => x.id === t.id))
    try {
      const { count } = await api('/api/contacts', organizationId, { method: 'PATCH', body: { ids: picked, tag: t.name, remove: has } })
      play(has ? 'off' : 'on')
      notify.info(`« ${t.name} » ${has ? 'retirée de' : 'ajoutée à'} ${plural(count, 'contact')}`)
      setItems((all) => all && all.map((c) => (picked.includes(c.id) ? { ...c, tags: has ? c.tags.filter((x) => x.id !== t.id) : [...c.tags.filter((x) => x.id !== t.id), t] } : c)))
    } catch (e: any) {
      notify.failed(e.message)
    }
  }
  const remove = async () => {
    setBusy(true)
    try {
      const { count } = await api('/api/contacts', organizationId, { method: 'DELETE', body: { ids: picked } })
      notify.done(plural(count, 'contact supprimé', 'contacts supprimés'))
      setDialog(null)
      setPicked([])
      void load()
    } catch (e: any) {
      notify.failed(e.message)
    } finally {
      setBusy(false)
    }
  }
  const exportAll = async () => {
    const all: Contact[] = []
    for (;;) {
      const { data, error } = await select(all.length, 1000)
      if (error) return notify.failed('Export impossible')
      all.push(...data.map(toContact))
      if (data.length < 1000) break
    }
    downloadCsv('Contacts', ['Nom', 'Téléphone', 'E-mail', 'Étiquettes', 'Reçoit les diffusions', 'Ajouté le'], all.map((c) => [isNamed(c) ? c.name : '', `+${c.phone}`, c.email, c.tags.map((t) => t.name), !c.marketing_opt_out, formatDay(c.created_at!)]))
  }

  const nobody = everyone === 0 && !query && !tag
  return (
    <Page
      title={<>{SECTIONS.contacts.label}{Boolean(everyone) && <span className="ml-2.5 text-[17px] font-normal tabular-nums text-muted-foreground">{formatNumber(everyone!)}</span>}</>}
      actions={
        <>
          <Menu trigger={<Button variant="ghost" size="icon" aria-label="Plus"><MoreHorizontal className="size-5" /></Button>}>
            {isOperator && <MenuItem onClick={() => setDialog('import')}><Icon name="upload" size={18} />Importer</MenuItem>}
            <MenuItem onClick={() => void exportAll()}><Icon name="download" size={18} />Exporter</MenuItem>
            {isOperator && <><MenuSeparator /><MenuItem onClick={() => setDialog('tags')}><Icon name="tag" size={18} />Étiquettes</MenuItem></>}
          </Menu>
          {isOperator && !nobody && <Button onClick={() => setDialog('add')}><Plus className="size-4" />Ajouter</Button>}
        </>
      }
    >
      {nobody ? (
        <Empty icon="contacts" tone="green" title="Vos clients arrivent ici tout seuls" action={isOperator && <div className="flex gap-2"><Button variant="secondary" onClick={() => setDialog('add')}>Ajouter un contact</Button><Button onClick={() => setDialog('import')}>Importer un fichier</Button></div>}>
          Chaque personne qui vous écrit sur WhatsApp est enregistrée. Vous pouvez aussi importer votre répertoire.
        </Empty>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2.5">
            <SearchField value={query} onChange={setQuery} placeholder="Nom, numéro ou e-mail" className="w-full sm:w-72" />
            {tags.length > 0 && (
              <div className="no-scrollbar -mx-4 flex min-w-0 max-w-[100vw] flex-1 gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0" role="group" aria-label="Filtrer par étiquette">
                {tags.map((t) => {
                  const on = tag === t.id
                  return (
                    <button key={t.id} type="button" aria-pressed={on} onClick={() => { setTag(on ? null : t.id); setPicked([]) }} className={cn('press flex h-9 shrink-0 items-center gap-2 rounded-full px-3.5 text-[13.5px] font-medium transition-colors', on ? 'bg-foreground text-background' : 'text-muted-foreground hover:bg-secondary/70 hover:text-foreground')}>
                      <span className="size-2 rounded-full" style={{ background: t.color }} />
                      {t.name}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
          {failed ? (
            <Empty icon="warning" title="Contacts indisponibles" action={<Button onClick={() => void load()}>Réessayer</Button>} />
          ) : !items ? (
            <SkeletonList rows={8} />
          ) : (
            <List>
              {items.map((c) => {
                const on = picked.includes(c.id)
                return (
                  <div key={c.id} className={cn('group flex min-h-[62px] items-center transition-colors', on ? 'bg-accent/60' : 'hover:bg-muted/70')}>
                    <button type="button" role="checkbox" aria-checked={on} aria-label={`Sélectionner ${c.name || formatPhone(c.phone)}`} onClick={() => toggle(c.id)} className="relative ml-2.5 flex size-12 shrink-0 items-center justify-center">
                      <Avatar name={isNamed(c) ? c.name : ''} size={38} className={cn('transition-opacity duration-150', on ? 'opacity-0' : 'group-hover:opacity-0 pointer-coarse:group-hover:opacity-100')} />
                      <span className={cn('absolute flex size-6 items-center justify-center rounded-full transition-[opacity,transform] duration-150', on ? 'bg-foreground text-background' : 'scale-90 bg-card opacity-0 ring-[1.5px] ring-inset ring-foreground/25 group-hover:scale-100 group-hover:opacity-100 pointer-coarse:opacity-0!')}>{on && <Check className="size-3.5" strokeWidth={3} />}</span>
                    </button>
                    <button type="button" onClick={() => (picked.length ? toggle(c.id) : setOpen(c))} className="flex min-w-0 flex-1 items-center gap-4 self-stretch py-2.5 pl-1.5 pr-4 text-left">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[14.5px] font-medium">{isNamed(c) ? c.name : formatPhone(c.phone)}</span>
                        <span className="block truncate text-[13px] text-muted-foreground">{isNamed(c) ? formatPhone(c.phone) : 'Sans nom'}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        {c.marketing_opt_out && <span title="Ne reçoit plus les diffusions" className="text-muted-foreground"><Icon name="mute" size={17} /></span>}
                        {c.tags.slice(0, 3).map((t) => (
                          <span key={t.id} title={t.name} className="flex items-center gap-1.5 rounded-full bg-secondary/80 text-[12px] font-medium max-sm:bg-transparent sm:px-2.5 sm:py-0.5"><span className="size-2 rounded-full" style={{ background: t.color }} /><span className="max-sm:sr-only">{t.name}</span></span>
                        ))}
                      </span>
                    </button>
                  </div>
                )
              })}
              {!items.length && <p className="py-14 text-center text-[14px] text-muted-foreground">Personne ne correspond.</p>}
            </List>
          )}
          <div ref={end} />
        </>
      )}

      <AnimatePresence>
        {picked.length > 0 && (
          <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 24 }} transition={{ type: 'spring', duration: 0.34, bounce: 0 }} className="fixed inset-x-0 bottom-24 z-30 flex justify-center px-4 lg:bottom-6 lg:left-56">
            <div className="flex items-center gap-0.5 rounded-full bg-foreground p-1.5 pl-2 text-background shadow-float [&_button]:text-background [&_button:hover]:bg-background/12">
              <button type="button" aria-label="Tout désélectionner" onClick={() => setPicked([])} className="press flex size-9 items-center justify-center rounded-full"><X className="size-4" /></button>
              <span className="mr-2 text-[14px] font-medium tabular-nums" role="status">{formatNumber(picked.length)}</span>
              {isOperator && (
                <Menu side="top" trigger={<button type="button" className="press flex h-9 items-center gap-2 rounded-full px-3 text-[13.5px] font-medium"><Icon name="tag" size={18} /><span className="max-sm:sr-only">Étiqueter</span></button>}>
                  {tags.map((t) => <MenuItem key={t.id} checked={picked.every((id) => items?.find((c) => c.id === id)?.tags.some((x) => x.id === t.id))} onClick={() => void label(t)}><span className="size-2.5 rounded-full" style={{ background: t.color }} />{t.name}</MenuItem>)}
                  {tags.length > 0 && <MenuSeparator />}
                  <MenuItem onClick={() => setDialog('tags')}><Icon name="add" size={18} />Nouvelle étiquette</MenuItem>
                </Menu>
              )}
              {isManager && (
                <>
                  <button type="button" onClick={() => (picked.length > 100 ? notify.info('Trop de contacts', 'Au-delà de 100, posez une étiquette puis choisissez-la dans la diffusion.') : router.push(`/dashboard/campaigns/new?contacts=${picked.join(',')}`))} className="press flex h-9 items-center gap-2 rounded-full px-3 text-[13.5px] font-medium"><Icon name="broadcast" size={18} /><span className="max-sm:sr-only">Diffuser</span></button>
                  <button type="button" aria-label="Supprimer" onClick={() => setDialog('delete')} className="press flex size-9 items-center justify-center rounded-full"><Icon name="trash" size={18} /></button>
                </>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <Sheet open={Boolean(open)} onOpenChange={() => setOpen(null)} title="" className="[&>div:nth-child(2)]:p-0" footer={open && <Link href={`/dashboard/inbox?to=${open.phone}`} className={buttonClass('default', 'default', 'w-full')}><Icon name="chat" size={18} />Écrire</Link>}>
        {open && (
          <ContactPanel
            key={open.id}
            organizationId={organizationId}
            contact={open}
            phone={open.phone}
            name={isNamed(open) ? open.name : null}
            onRename={async (name) => {
              try {
                await api('/api/contacts', organizationId, { body: { contacts: [{ phone: open.phone, name }] } })
                setOpen({ ...open, name })
                void refreshOne(open.id)
              } catch (e: any) {
                notify.failed(e.message)
              }
            }}
            onChanged={() => void refreshOne(open.id)}
            onDeleted={() => {
              setOpen(null)
              void load()
            }}
          />
        )}
      </Sheet>
      {organizationId && dialog === 'add' && <AddContact organizationId={organizationId} code={code} onClose={() => setDialog(null)} onDone={() => { setDialog(null); void load() }} />}
      {organizationId && <ImportContacts key={code} organizationId={organizationId} open={dialog === 'import'} onOpenChange={(o) => setDialog(o ? 'import' : null)} countryCode={code} tags={tags.map((t) => t.name)} onDone={() => { void load(); void loadTags() }} />}
      <ManageTags organizationId={organizationId} tags={tags} open={dialog === 'tags'} onOpenChange={(o) => setDialog(o ? 'tags' : null)} onChanged={() => { void loadTags(); void load() }} />
      <Confirm open={dialog === 'delete'} onOpenChange={() => setDialog(null)} title={`Supprimer ${plural(picked.length, 'contact')} ?`} description="Leurs fiches, notes et étiquettes seront effacées. Vos conversations restent." action="Supprimer" loading={busy} onConfirm={() => void remove()} />
    </Page>
  )
}

function AddContact({ organizationId, code, onClose, onDone }: { organizationId: string; code: string; onClose: () => void; onDone: () => void }) {
  const [phone, setPhone] = useState(code && `+${code} `)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const digits = phone.replace(/\D/g, '').replace(/^00/, '')
  const valid = digits.length >= 10 && digits.length <= 15
  const save = async () => {
    if (!valid || busy) return
    setBusy(true)
    try {
      const { added } = await api('/api/contacts', organizationId, { body: { contacts: [{ phone: digits, name }] } })
      notify.done(added ? 'Contact ajouté' : 'Contact déjà connu, mis à jour')
      onDone()
    } catch (e: any) {
      notify.failed(e.message)
      setBusy(false)
    }
  }
  return (
    <Dialog open onOpenChange={onClose} title="Nouveau contact" className="max-w-sm" footer={<Button loading={busy} disabled={!valid} onClick={() => void save()}>Ajouter</Button>}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <Field label="Numéro WhatsApp" hint={valid ? formatPhone(digits) : 'Avec l’indicatif du pays'}><Input autoFocus type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+237 6 90 00 00 00" /></Field>
        <Field label="Nom"><Input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="Awa Ndiaye" /></Field>
        <button type="submit" className="sr-only" tabIndex={-1}>Ajouter</button>
      </form>
    </Dialog>
  )
}
