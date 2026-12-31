'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Plus, X } from 'lucide-react'
import { Button, buttonClass } from '@/components/ui/button'
import { FileField } from '@/components/ui/file-field'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/page'
import { Segmented } from '@/components/ui/segmented'
import { Select } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { TokenField } from '@/components/ui/token-field'
import { ProductGrid } from '@/components/catalog/product-grid'
import { bodyOf, templateTitle, useApprovedTemplates } from '@/components/inbox/template-picker'
import { useLoaded } from '@/hooks/use-loaded'
import { blockOf, BLOCKS, choicesOf, CONDITION_OPERATORS, duration, needsValue, newChoice, paymentAmount, productIds, tokenLabel, type Choice } from '@/lib/automations/blocks'
import { api } from '@/lib/api'
import { formatPhone } from '@/lib/format'
import { play } from '@/lib/sound'
import { createClient } from '@/lib/supabase/client'
import { templateFields, type Filling } from '@/lib/templates/fill'
import { useBuilder } from './context'
import { Duration, Pick, WordList, Words } from './fields'
import { BlockRow } from './picker'
import { Calendar, Http, Notion, Sheets, Telegram } from './panel-connect'
import type { BuilderNode } from './types'

export interface FormProps {
  d: Record<string, any>
  /** What the action says (older steps keep it in several places) */
  p: Record<string, any>
  set: (data: Record<string, unknown>) => void
  setP: (payload: Record<string, unknown>) => void
}

/** Name, field, help. Not a <label>: these fields hold their own buttons. */
export const Line = ({ label, hint, children }: { label?: React.ReactNode; hint?: React.ReactNode; children: React.ReactNode }) => (
  <div className="flex flex-col gap-1.5">
    {label && <span className="text-[13px] font-medium">{label}</span>}
    {children}
    {hint && <span className="text-[12.5px] leading-snug text-muted-foreground">{hint}</span>}
  </div>
)
const Toggle = ({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }) => (
  <div className="flex items-center justify-between gap-4 text-[14px]">
    {label}
    <Switch ariaLabel={label} checked={checked} onCheckedChange={onChange} />
  </div>
)
const Tip = ({ children }: { children: React.ReactNode }) => (
  <p className="flex gap-2.5 rounded-2xl bg-muted px-3.5 py-3 text-[13px] leading-snug text-muted-foreground">
    <Icon name="info" size={17} className="mt-px" />
    <span>{children}</span>
  </p>
)

/** Settings of the selected step. */
export function StepPanel({ node, phone }: { node: BuilderNode; phone?: React.ReactNode }) {
  const { update } = useBuilder()
  const d = node.data as Record<string, any>
  const p = d.actionPayload ?? {}
  const set = (data: Record<string, unknown>) => update(node.id, data)
  const setP = (payload: Record<string, unknown>) => update(node.id, { actionPayload: { ...p, ...payload } })
  const Form = FORMS[blockOf(node)?.key ?? ''] ?? (node.type === 'triggerNode' ? Trigger : null)
  if (!Form) return <Tip>Cette étape vient d’une ancienne version et ne fait plus rien. Supprimez-la.</Tip>
  return (
    <div className="flex flex-col gap-5">
      <Form d={d} p={p} set={set} setP={setP} />
      {node.type === 'triggerNode' && phone}
    </div>
  )
}

function Trigger({ d, set }: FormProps) {
  const { forms } = useBuilder()
  const [choosing, setChoosing] = useState(false)
  const type = d.triggerType || 'keyword'
  const current = BLOCKS.find((b) => b.group === 'when' && b.sub === type)
  return (
    <>
      <div className="grid grid-cols-1 gap-0.5">
        {choosing || !current ? (
          BLOCKS.filter((b) => b.group === 'when').map((b) => (
            <BlockRow
              key={b.key}
              block={b}
              active={b.sub === type}
              onClick={() => {
                set({ triggerType: b.sub, ...(b.sub !== type && { triggerValue: '' }) })
                setChoosing(false)
              }}
            />
          ))
        ) : (
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1 px-2">
              <BlockRow block={current} onClick={() => setChoosing(true)} />
            </div>
            <Button variant="secondary" size="sm" onClick={() => setChoosing(true)}>Changer</Button>
          </div>
        )}
      </div>
      {type === 'keyword' && (
        <Line label="Mots attendus" hint="Laissez vide pour réagir à n’importe quel message.">
          <WordList value={d.triggerValue ?? ''} onChange={(triggerValue) => set({ triggerValue })} placeholder="prix, tarif, combien" />
        </Line>
      )}
      {type === 'flow_completed' && (
        <Line label="Formulaire">
          <Select aria-label="Formulaire" value={d.triggerValue ?? ''} onValueChange={(triggerValue) => set({ triggerValue })}>
            <option value="">N’importe lequel</option>
            {forms.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </Select>
        </Line>
      )}
      {(type === 'payment_confirmed' || type === 'payment_failed' || type === 'order_created') && (
        <Tip>Le message part si le client vous a écrit dans les dernières 24 h. Sinon, utilisez un modèle.</Tip>
      )}
    </>
  )
}

const Message = ({ d, p, setP }: FormProps) => (
  <Line>
    <Words label="Message" rows={6} placeholder="Bonjour, comment puis-je vous aider ?" value={p.text ?? d.text ?? ''} onChange={(text) => setP({ text })} />
  </Line>
)

function Choices({ d, p, set, setP }: FormProps) {
  const choices = choicesOf(d)
  const change = (next: Choice[]) => setP({ choices: next })
  return (
    <>
      <Line label="Question">
        <Words label="Question" rows={3} placeholder="Comment puis-je vous aider ?" value={p.text ?? ''} onChange={(text) => setP({ text })} />
      </Line>
      <Line label="Choix" hint={choices.length > 3 ? 'Au-delà de trois, WhatsApp les range dans une liste à ouvrir.' : 'Chaque choix ouvre son propre chemin.'}>
        <div className="space-y-2">
          {choices.map((c, i) => (
            <div key={c.id} className="relative animate-in-up">
              <Input aria-label={`Choix ${i + 1}`} maxLength={20} placeholder={['Voir les articles', 'Suivre ma commande', 'Parler à quelqu’un'][i] ?? `Choix ${i + 1}`} value={c.label} onChange={(e) => change(choices.map((x) => (x.id === c.id ? { ...x, label: e.target.value } : x)))} className="pr-11" />
              {choices.length > 1 && (
                <button type="button" aria-label={`Retirer le choix ${i + 1}`} onClick={() => { play('off'); change(choices.filter((x) => x.id !== c.id)) }} className="press absolute inset-y-0 right-1 my-auto flex size-9 items-center justify-center rounded-full text-muted-foreground hover:text-foreground">
                  <X className="size-4" />
                </button>
              )}
            </div>
          ))}
          {choices.length < 10 && <Button variant="secondary" size="sm" onClick={() => { play('on'); change([...choices, newChoice()]) }}><Plus className="size-4" />Ajouter un choix</Button>}
        </div>
      </Line>
      {choices.length > 3 && (
        <Line label="Bouton de la liste">
          <Input aria-label="Bouton de la liste" maxLength={20} placeholder="Choisir" value={p.button ?? ''} onChange={(e) => setP({ button: e.target.value })} />
        </Line>
      )}
      <Line label="Attendre au plus">
        <Duration value={Number(d.timeoutMinutes) || 1440} onChange={(timeoutMinutes) => set({ timeoutMinutes })} presets={[30, 180, 1440, 4320]} />
      </Line>
    </>
  )
}

function Template({ d, p, set, setP }: FormProps) {
  const { organizationId, tokens } = useBuilder()
  const templates = useApprovedTemplates(organizationId)
  const name = p.templateName || p.template_name || d.templateName || d.templateId || ''
  if (!templates) return <Skeleton className="h-40 rounded-2xl" />
  const picked = templates.find((t) => t.name === name)
  // Older steps numbered their values
  const filling: Filling = p.filling ?? Object.fromEntries(Object.entries(p.templateVariablesMapping ?? {}).map(([n, v]) => [`body_${n}`, { customText: String(v) }]))
  const fields = templateFields(picked?.components)
  return (
    <>
      <Line label="Modèle" hint={!templates.length && <>Aucun modèle approuvé. <Link href="/dashboard/templates" className="font-medium text-foreground underline">Créer un modèle</Link></>}>
        <Select
          aria-label="Modèle"
          value={picked?.name ?? ''}
          onValueChange={(value) => {
            const t = templates.find((x) => x.name === value)
            set({ templateName: value, templateId: value, actionLanguage: t?.language, actionPayload: { templateName: value, languageCode: t?.language, filling: {} } })
          }}
        >
          <option value="" disabled>Choisir</option>
          {templates.map((t) => <option key={t.id} value={t.name}>{templateTitle(t)}</option>)}
        </Select>
      </Line>
      {picked && <p className="whitespace-pre-wrap rounded-2xl rounded-br-md bg-bubble-out px-3.5 py-2.5 text-[14px] leading-snug">{bodyOf(picked.components)}</p>}
      {fields.map((f) => {
        const value = filling[f.key]?.customText ?? ''
        const change = (customText: string) => setP({ filling: { ...filling, [f.key]: { customText } }, templateVariablesMapping: undefined })
        return (
          <Line key={f.key} label={f.label.charAt(0).toUpperCase() + f.label.slice(1)}>
            {f.kind === 'image' || f.kind === 'video' || f.kind === 'document' ? (
              <FileField kind={f.kind} value={value || f.example} onChange={change} />
            ) : (
              <TokenField label={f.label} tokens={tokens} labelOf={tokenLabel} value={value} onChange={change} placeholder={f.example} />
            )}
          </Line>
        )
      })}
    </>
  )
}

function Form({ d, p, set }: FormProps) {
  const { forms } = useBuilder()
  const id = d.flowId || p.flowId || p.flow_id || ''
  const picked = forms.find((f) => f.id === id || f.name === id)
  const wait = d.waitForResponse !== false
  return (
    <>
      <Line label="Formulaire" hint={!forms.length ? <>Aucun formulaire. <Link href="/dashboard/flows" className="font-medium text-foreground underline">Créer un formulaire</Link></> : picked && !picked.published && 'Encore en brouillon : publiez-le pour vos clients.'}>
        <Select aria-label="Formulaire" value={picked?.id ?? ''} onValueChange={(flowId) => set({ flowId, flowName: forms.find((f) => f.id === flowId)?.name, actionPayload: { ...p, flowId } })}>
          <option value="" disabled>Choisir</option>
          {forms.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </Select>
      </Line>
      <Line label="Message">
        <Words label="Message" rows={3} placeholder="Quelques questions pour bien vous répondre." value={d.ctaMessage || p.bodyText || ''} onChange={(ctaMessage) => set({ ctaMessage })} />
      </Line>
      <Line label="Bouton">
        <Input aria-label="Bouton" maxLength={20} value={d.buttonText ?? ''} onChange={(e) => set({ buttonText: e.target.value })} placeholder="Ouvrir" />
      </Line>
      <Toggle label="Attendre la réponse" checked={wait} onChange={(waitForResponse) => set({ waitForResponse })} />
      {wait && (
        <Line label="Au plus">
          <Duration value={Number(d.timeoutMinutes) || 1440} onChange={(timeoutMinutes) => set({ timeoutMinutes })} presets={[60, 720, 1440, 4320]} />
        </Line>
      )}
    </>
  )
}

const Assistant = ({ p, setP }: FormProps) => (
  <>
    <Line label="Consigne" hint="Facultatif. Il connaît déjà vos informations et votre ton.">
      <Words label="Consigne" rows={5} placeholder="Propose un rendez-vous cette semaine." value={p.prompt || p.agentPrompt || ''} onChange={(prompt) => setP({ prompt, agentPrompt: undefined })} />
    </Line>
    <Link href="/dashboard/assistant" className={buttonClass('secondary', 'sm', 'self-start')}>Régler l’assistant</Link>
  </>
)

function Condition({ d, set }: FormProps) {
  const { tokens, forms, organizationId } = useBuilder()
  const tags = useTags(organizationId)
  const field = (d.conditionField || 'message.text').replace(/^flow\.response\./, '')
  const known = [...tokens.filter((t) => !['contact.first_name', 'payment_url', 'date'].includes(t.path)), { path: 'tag', label: 'Étiquette du client' }]
  const options = forms.flatMap((f) => f.fields).find((f) => f.name === field && f.options.length)?.options
  const numeric = field === 'order.total' || field === 'amount'
  const operators = CONDITION_OPERATORS.filter(([id]) => (field === 'tag' ? ['equals', 'not_equals'].includes(id) : options ? ['equals', 'not_equals', 'not_empty'].includes(id) : numeric ? ['greater_than', 'less_than', 'equals'].includes(id) : true))
  const operator = operators.some(([id]) => id === d.conditionType) ? d.conditionType : operators[0][0]
  // The choice shown is the one kept
  useEffect(() => {
    if (operator !== d.conditionType) set({ conditionType: operator })
  }, [operator]) // eslint-disable-line react-hooks/exhaustive-deps
  const choices = field === 'tag' ? tags?.map((t) => ({ id: t, title: t })) : options
  return (
    <>
      <Line label="Regarder">
        <Select aria-label="Regarder" value={field} onValueChange={(conditionField) => set({ conditionField, conditionValue: '' })}>
          {!known.some((t) => t.path === field) && <option value={field}>{tokenLabel(field)}</option>}
          {known.map((t) => <option key={t.path} value={t.path}>{t.label}</option>)}
        </Select>
      </Line>
      <Line label="Le chemin « Oui » si la valeur">
        <Select aria-label="Comparaison" value={operator} onValueChange={(conditionType) => set({ conditionType })}>
          {operators.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </Select>
      </Line>
      {needsValue(operator) &&
        (choices?.length ? (
          <div className="flex flex-wrap gap-1.5">
            {choices.map((c) => <Pick key={c.id} active={d.conditionValue === c.id} onClick={() => set({ conditionValue: c.id })}>{c.title}</Pick>)}
          </div>
        ) : (
          <Words label="Valeur" placeholder={numeric ? '10000' : field === 'tag' ? 'Client' : 'oui'} value={String(d.conditionValue ?? '')} onChange={(conditionValue) => set({ conditionValue })} />
        ))}
    </>
  )
}

const Reply = ({ d, set }: FormProps) => (
  <>
    <Line label="Au plus" hint="Passé ce délai, l’automatisation prend le chemin « Sans réponse ».">
      <Duration value={Number(d.timeoutMinutes) || 1440} onChange={(timeoutMinutes) => set({ timeoutMinutes })} presets={[30, 180, 1440, 4320]} />
    </Line>
    <Line label="Nom de la réponse" hint="Pour la reprendre dans une étape suivante.">
      <NameInput value={d.saveAs ?? ''} onChange={(saveAs) => set({ saveAs })} />
    </Line>
  </>
)
/** "Taille du sac" is kept as taille_du_sac */
function NameInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value ? tokenLabel(value) : '')
  return (
    <Input
      aria-label="Nom de la réponse"
      value={text}
      placeholder="Réponse"
      onChange={(e) => {
        setText(e.target.value)
        onChange(e.target.value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'reponse')
      }}
    />
  )
}

const Delay = ({ d, set }: FormProps) => (
  <>
    <Line>
      <Duration value={Number(d.delayMinutes) || 0} onChange={(delayMinutes) => set({ delayMinutes, delaySeconds: undefined })} />
    </Line>
    {Number(d.delayMinutes) >= 1440 && <Tip>Après {duration(1440)} sans message du client, WhatsApp n’accepte que les modèles approuvés.</Tip>}
  </>
)

const Payment = ({ d, p, setP }: FormProps) => (
  <>
    <Line label="Montant en FCFA">
      <Words label="Montant en FCFA" placeholder="15000" value={String(paymentAmount(d))} onChange={(paymentAmount) => setP({ paymentAmount, amount: undefined })} />
    </Line>
    <Line label="Message" hint="Le lien est ajouté à la fin.">
      <Words label="Message" rows={3} value={p.message || p.paymentMessage || d.paymentMessage || ''} onChange={(paymentMessage) => setP({ paymentMessage, message: undefined })} />
    </Line>
  </>
)

function Products({ d, p, setP, set }: FormProps) {
  const { organizationId } = useBuilder()
  const ids = productIds(d)
  return (
    <>
      <Line label="Message">
        <Words label="Message" rows={2} placeholder="Voici notre sélection." value={p.text || d.text || ''} onChange={(text) => setP({ text })} />
      </Line>
      <Line label={ids.length ? `Articles (${ids.length})` : 'Articles'}>
        <ProductGrid
          organizationId={organizationId}
          ids={ids}
          max={30}
          onChange={(next, products) => set({ actionType: 'send_product_list', actionPayload: { ...p, productRetailerIds: next, productRetailerId: undefined, catalogId: products[0]?.catalogId ?? p.catalogId } })}
        />
      </Line>
      {ids.length > 1 && (
        <Line label="Présentation" hint={ids.length > 10 ? 'Au-delà de dix articles, WhatsApp les présente en liste.' : undefined}>
          <Segmented
            label="Présentation"
            className="w-full"
            options={[{ value: 'carousel', label: 'À défiler' }, { value: 'list', label: 'En liste' }]}
            value={p.layout === 'carousel' && ids.length <= 10 ? 'carousel' : 'list'}
            onChange={(layout) => setP({ layout: ids.length > 10 ? 'list' : layout })}
          />
        </Line>
      )}
    </>
  )
}

const Catalog = ({ d, p, setP }: FormProps) => (
  <Line>
    <Words label="Message" rows={3} value={p.message || d.catalogMessage || ''} onChange={(message) => setP({ message })} />
  </Line>
)

const useTags = (organizationId: string) =>
  useLoaded(`tags:${organizationId}`, () => createClient().from('tags').select('name').eq('organization_id', organizationId).order('name').then(({ data }) => (data ?? []).map((t) => t.name as string)), [])

function Tag({ d, p, setP }: FormProps) {
  const { organizationId } = useBuilder()
  const tags = useTags(organizationId)
  const value = p.tagName || d.tagName || ''
  return (
    <Line>
      <Input aria-label="Étiquette" value={value} placeholder="Client fidèle" maxLength={40} onChange={(e) => setP({ tagName: e.target.value })} />
      {Boolean(tags?.length) && (
        <div className="flex flex-wrap gap-1.5 pt-1.5">
          {tags!.map((t) => <Pick key={t} active={t === value} onClick={() => setP({ tagName: t })}>{t}</Pick>)}
        </div>
      )}
    </Line>
  )
}

function Assign({ d, p, set }: FormProps) {
  const { organizationId } = useBuilder()
  const members = useLoaded(`members:${organizationId}`, () => api('/api/organization/members', organizationId).then((r) => r.members ?? []), []) as any[] | null
  const value = p.assignedUserId || p.agentId || d.assignedUserId || ''
  if (!members) return <Skeleton className="h-24 rounded-2xl" />
  return (
    <Line label="Qui répond ?" hint={value === 'assistant' ? 'Il répond à ce client, même si les réponses automatiques sont coupées ailleurs.' : 'Cette personne est prévenue, et l’assistant lui laisse la conversation.'}>
      <Select
        aria-label="Qui répond ?"
        value={value}
        onValueChange={(assignedUserId) => {
          const m = members.find((x) => (x.user_id ?? x.id) === assignedUserId)
          set({ assigneeName: assignedUserId === 'assistant' ? 'l’assistant' : m?.full_name || m?.email, actionPayload: { ...p, assignedUserId, agentId: undefined } })
        }}
      >
        <option value="" disabled>Choisir</option>
        <option value="assistant">Assistant</option>
        {members.filter((m) => m.role !== 'VIEWER').map((m) => <option key={m.user_id ?? m.id} value={m.user_id ?? m.id}>{m.full_name || m.email}</option>)}
      </Select>
    </Line>
  )
}

const FORMS: Record<string, (props: FormProps) => React.ReactNode> = {
  'send:message': Message,
  'send:choices': Choices,
  'send:template': Template,
  'send:form': Form,
  'send:assistant': Assistant,
  'decide:if': Condition,
  'decide:reply': Reply,
  'decide:delay': Delay,
  'sell:payment': Payment,
  'sell:products': Products,
  'sell:catalog': Catalog,
  'organize:tag': Tag,
  'organize:untag': Tag,
  'organize:assign': Assign,
  'connect:sheets': Sheets,
  'connect:calendar': Calendar,
  'connect:notion': Notion,
  'connect:telegram': Telegram,
  'connect:http': Http,
}

/** Which WhatsApp number it listens on. Asked only when there are several. */
export function PhoneLine({ value, onChange }: { value: string | null; onChange: (id: string | null) => void }) {
  const { organizationId } = useBuilder()
  const phones = useLoaded(
    `phones:${organizationId}`,
    () => createClient().from('whatsapp_config').select('phone_number_id, phone_label, display_phone_number').eq('organization_id', organizationId).order('is_default', { ascending: false }).then(({ data }) => data ?? []),
    []
  ) as any[] | null
  if (!phones || (phones.length < 2 && !value)) return null
  return (
    <Line label="Numéro WhatsApp">
      <Select aria-label="Numéro WhatsApp" value={value ?? ''} onValueChange={(id) => onChange(id || null)}>
        <option value="">Tous</option>
        {phones.map((x) => <option key={x.phone_number_id} value={x.phone_number_id}>{[x.phone_label, formatPhone(x.display_phone_number)].filter(Boolean).join(' · ')}</option>)}
      </Select>
    </Line>
  )
}
