'use client'

import { useEffect, useRef } from 'react'
import { ChevronDown, GripVertical, MoreHorizontal, X } from 'lucide-react'
import type { DragControls } from 'framer-motion'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Menu, MenuItem, MenuLabel, MenuSeparator } from '@/components/ui/menu'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import type { VisualComponent } from '@/lib/whatsapp/flows/validator'
import { filesOf, isPicker } from '@/lib/whatsapp/flows/parser'
import { hasChoices, isText, kindOf, KINDS } from './kinds'

/** A text that grows as it is typed, without looking like a field. */
export function Editable({ value, onChange, onBlur, label, placeholder, className, maxLength, autoFocus, multiline, readOnly }: { value: string; onChange: (v: string) => void; onBlur?: () => void; label: string; placeholder?: string; className?: string; maxLength?: number; autoFocus?: boolean; multiline?: boolean; readOnly?: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (autoFocus) ref.current?.focus({ preventScroll: false })
  }, [autoFocus])
  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      readOnly={readOnly}
      aria-label={label}
      placeholder={placeholder}
      maxLength={maxLength}
      onBlur={onBlur}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !multiline) e.preventDefault()
      }}
      onChange={(e) => onChange(multiline ? e.target.value : e.target.value.replace(/\n/g, ' '))}
      className={cn('block w-full resize-none bg-transparent outline-none [field-sizing:content] placeholder:text-muted-foreground/60', className)}
    />
  )
}

/** One question, edited where it is read. */
export function Question({ c, active, canEdit, onActivate, onChange, onRemove, onCopy, pages, onMove, drag }: {
  c: VisualComponent
  active: boolean
  canEdit: boolean
  onActivate: () => void
  onChange: (patch: Partial<VisualComponent>) => void
  onRemove: () => void
  onCopy: () => void
  /** Other pages it can go to */
  pages: { index: number; title: string }[]
  onMove: (page: number) => void
  drag: DragControls
}) {
  const kind = kindOf(c)
  const text = isText(c)
  const options = c.options ?? []
  const setOption = (i: number, title: string) => onChange({ options: options.map((o, j) => (j === i ? { ...o, id: title.trim() || o.id, title } : o)) })
  const last = useRef<HTMLDivElement>(null)
  const addOption = () => {
    onChange({ options: [...options, { id: '', title: '' }] })
    setTimeout(() => [...(last.current?.querySelectorAll('input') ?? [])].pop()?.focus(), 30)
  }

  return (
    <div
      onFocusCapture={() => !active && onActivate()}
      onClick={() => !active && onActivate()}
      className={cn('group relative rounded-[18px] px-4 py-3.5 transition-[background-color,box-shadow] duration-150', active ? 'bg-card shadow-[0_0_0_2px_var(--ring)]' : 'hover:bg-muted/60')}
    >
      {canEdit && (
        <button
          type="button"
          aria-label="Déplacer"
          onPointerDown={(e) => {
            e.preventDefault()
            drag.start(e)
          }}
          className={cn('absolute -left-1 top-3 flex h-7 w-5 cursor-grab touch-none items-center justify-center text-muted-foreground/60 transition-opacity active:cursor-grabbing lg:-left-6', active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 pointer-coarse:opacity-60')}
        >
          <GripVertical className="size-4" />
        </button>
      )}
      <div className="flex items-start gap-2">
        {c.type === 'OptIn' && <span className="mt-0.5 size-5 shrink-0 rounded-md border-[1.5px] border-foreground/25" />}
        <Editable
          value={c.label ?? ''}
          readOnly={!canEdit}
          autoFocus={active && !c.label}
          multiline={c.type === 'TextBody'}
          label={text ? (kind?.label ?? 'Texte') : 'Question'}
          placeholder={kind?.placeholder}
          maxLength={c.type === 'TextBody' ? 1000 : c.type === 'OptIn' ? 120 : 80}
          onChange={(label) => onChange({ label })}
          className={cn(c.type === 'TextHeading' ? 'font-heading text-[19px] font-semibold leading-snug tracking-tight' : c.type === 'TextBody' || c.type === 'TextCaption' ? 'text-[14.5px] leading-relaxed' : 'text-[15px] font-medium leading-snug')}
        />
        {!text && !c.required && <span className="mt-0.5 shrink-0 text-[12.5px] text-muted-foreground">Facultatif</span>}
      </div>

      {(c.type === 'TextInput' || c.type === 'TextArea' || c.type === 'DatePicker') && (
        <div className={cn('mt-2.5 flex items-center justify-between rounded-xl px-3.5 ring-1 ring-inset ring-border', c.type === 'TextArea' ? 'h-20 items-start py-3' : 'h-11')}>
          <span className="text-[13.5px] text-muted-foreground/70">{kind?.label}</span>
          <Icon name={kind?.icon ?? 'text'} size={18} className="text-muted-foreground" />
        </div>
      )}
      {isPicker(c) && (
        <div className="mt-2.5 flex h-16 items-center justify-center gap-2.5 rounded-xl text-[13.5px] text-muted-foreground ring-1 ring-inset ring-border">
          <Icon name={kind?.icon ?? 'file'} size={20} />
          {filesOf(c) > 1 ? `Jusqu’à ${filesOf(c)} ${c.type === 'PhotoPicker' ? 'photos' : 'documents'}` : c.type === 'PhotoPicker' ? 'Une photo' : 'Un document'}
        </div>
      )}
      {hasChoices(c) && (
        <div ref={last} className="mt-2.5 space-y-1">
          {options.map((o, i) => (
            <div key={i} className="flex h-9 items-center gap-2.5">
              {c.type === 'Dropdown' ? <span className="w-4 text-center text-[13px] tabular-nums text-muted-foreground">{i + 1}</span> : <span className={cn('size-[18px] shrink-0 border-[1.5px] border-foreground/25', c.type === 'CheckboxGroup' ? 'rounded-md' : 'rounded-full')} />}
              <input
                value={o.title}
                readOnly={!canEdit}
                maxLength={30}
                aria-label={`Choix ${i + 1}`}
                placeholder={`Choix ${i + 1}`}
                onChange={(e) => setOption(i, e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    addOption()
                  } else if (e.key === 'Backspace' && !o.title && options.length > 1) {
                    e.preventDefault()
                    onChange({ options: options.filter((_, j) => j !== i) })
                  }
                }}
                className="min-w-0 flex-1 bg-transparent text-[14.5px] outline-none placeholder:text-muted-foreground/60"
              />
              {canEdit && active && options.length > 1 && (
                <button type="button" aria-label={`Retirer le choix ${i + 1}`} onClick={() => onChange({ options: options.filter((_, j) => j !== i) })} className="press flex size-7 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary">
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          ))}
          {canEdit && active && (
            <button type="button" onClick={addOption} className="press flex h-9 items-center gap-2.5 text-[14px] font-medium text-muted-foreground hover:text-foreground">
              <Icon name="add" size={18} />
              Ajouter un choix
            </button>
          )}
        </div>
      )}
      {c.helper_text !== undefined && !text && (
        <Editable value={c.helper_text} readOnly={!canEdit} onChange={(helper_text) => onChange({ helper_text })} label="Aide" placeholder="Une aide pour répondre" maxLength={80} className="mt-2 text-[13px] text-muted-foreground" />
      )}

      {active && canEdit && (
        <div className="-mb-1 mt-3 flex animate-in-up items-center gap-1 border-t pt-2.5">
          <Menu
            align="start"
            trigger={
              <Button variant="ghost" size="sm" className="-ml-2">
                <Icon name={kind?.icon ?? 'text'} size={17} />
                {kind?.label ?? c.type}
                <ChevronDown className="size-3.5" />
              </Button>
            }
          >
            {KINDS.filter((k) => ['TextHeading', 'TextBody'].includes(k.type) === text).map((k) => (
              <MenuItem
                key={k.key}
                checked={k === kind}
                onClick={() => onChange({ type: k.type, input_type: k.input, options: ['RadioButtons', 'CheckboxGroup', 'Dropdown'].includes(k.type) ? (options.length ? options : [{ id: '', title: '' }, { id: '', title: '' }]) : undefined })}
              >
                <Icon name={k.icon} size={18} />
                {k.label}
              </MenuItem>
            ))}
          </Menu>
          <span className="flex-1" />
          {!text && (
            <label className="flex items-center gap-2.5 pr-1 text-[13px] text-muted-foreground">
              Obligatoire
              <Switch ariaLabel="Obligatoire" checked={Boolean(c.required)} onCheckedChange={(required) => onChange({ required })} className="scale-[.82]" />
            </label>
          )}
          <Button variant="ghost" size="icon-sm" aria-label="Supprimer la question" onClick={onRemove}><Icon name="trash" size={17} /></Button>
          <Menu trigger={<Button variant="ghost" size="icon-sm" aria-label="Plus d’options"><MoreHorizontal className="size-4" /></Button>}>
            <MenuItem onClick={onCopy}><Icon name="copy" size={18} />Dupliquer</MenuItem>
            {(['TextInput', 'TextArea', 'DatePicker'].includes(c.type) || isPicker(c)) && <MenuItem onClick={() => onChange({ helper_text: c.helper_text === undefined ? '' : undefined })}><Icon name="help" size={18} />{c.helper_text === undefined ? 'Ajouter une aide' : 'Retirer l’aide'}</MenuItem>}
            {isPicker(c) && (
              <>
                <MenuSeparator />
                <MenuLabel>Nombre de fichiers</MenuLabel>
                {[1, 3, 5, 10].map((n) => <MenuItem key={n} checked={filesOf(c) === n} onClick={() => onChange({ max_files: n })}>{n === 1 ? 'Un seul' : `Jusqu’à ${n}`}</MenuItem>)}
              </>
            )}
            {pages.length > 0 && (
              <>
                <MenuSeparator />
                <MenuLabel>Déplacer vers</MenuLabel>
                {pages.map((x) => <MenuItem key={x.index} onClick={() => onMove(x.index)}>{x.title || `Page ${x.index + 1}`}</MenuItem>)}
              </>
            )}
          </Menu>
        </div>
      )}
    </div>
  )
}
