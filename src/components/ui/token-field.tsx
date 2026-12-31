'use client'

import { useEffect, useRef } from 'react'
import { cn } from '@/lib/utils'
import { Icon } from './icon'
import { fieldClass } from './input'
import { Menu, MenuItem } from './menu'

export interface Token {
  path: string
  label: string
}

const SPLIT = /(\{\{\s*[^}]+?\s*\}\})/
const pathOf = (raw: string) => raw.slice(2, -2).trim()

/** Text where "{{ contact.first_name }}" shows, and is deleted, as one word: Prénom. */
export function TokenField({
  value, onChange, tokens, labelOf, placeholder, rows = 1, label, invalid, readOnly, className, fieldClassName,
}: {
  value: string
  onChange: (value: string) => void
  tokens: Token[]
  /** Name of a variable that is not in the list */
  labelOf?: (path: string) => string
  placeholder?: string
  rows?: number
  label: string
  invalid?: boolean
  readOnly?: boolean
  className?: string
  fieldClassName?: string
}) {
  const box = useRef<HTMLDivElement>(null)
  const written = useRef<string | null>(null)
  const caret = useRef<Range | null>(null)
  const inserted = useRef(false)

  const nameOf = (path: string) => tokens.find((t) => t.path === path)?.label ?? labelOf?.(path) ?? path
  const pill = (path: string) => {
    const el = document.createElement('span')
    el.contentEditable = 'false'
    el.dataset.token = path
    el.className = 'mx-px inline-block rounded-md bg-accent px-1.5 text-[0.93em] font-medium text-accent-foreground'
    el.textContent = nameOf(path)
    return el
  }

  useEffect(() => {
    // A variable renamed elsewhere
    box.current?.querySelectorAll<HTMLElement>('[data-token]').forEach((el) => {
      const name = nameOf(el.dataset.token!)
      if (el.textContent !== name) el.textContent = name
    })
    // Written by this field: the caret stays where it is
    if (!box.current || written.current === value) return
    written.current = value
    box.current.replaceChildren(...value.split(SPLIT).filter(Boolean).map((part) => (SPLIT.test(part) ? pill(pathOf(part)) : document.createTextNode(part))))
  })

  const read = () => {
    const visit = (node: Node): string => {
      if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? ''
      const el = node as HTMLElement
      if (el.dataset?.token) return `{{ ${el.dataset.token} }}`
      if (el.tagName === 'BR') return el.nextSibling || el.previousSibling?.nodeName === 'BR' ? '\n' : ''
      return [...el.childNodes].map(visit).join('')
    }
    const text = visit(box.current!).replace(/\u00a0/g, ' ')
    written.current = text
    onChange(text)
  }
  const remember = () => {
    const selection = getSelection()
    if (selection?.rangeCount && box.current?.contains(selection.anchorNode)) caret.current = selection.getRangeAt(0).cloneRange()
  }
  // The menu gives the focus back: typing goes on right after the word
  const restore = () => {
    const selection = getSelection()
    if (!inserted.current || !caret.current || !selection) return
    selection.removeAllRanges()
    selection.addRange(caret.current)
  }
  // A word cannot be edited from the inside: the caret goes to the nearest side of it
  const step = (e: React.MouseEvent) => {
    const word = (e.target as HTMLElement).closest<HTMLElement>('[data-token]')
    if (!word || readOnly) return
    const { left, width } = word.getBoundingClientRect()
    const range = document.createRange()
    if (e.clientX < left + width / 2) range.setStartBefore(word)
    else range.setStartAfter(word)
    range.collapse(true)
    box.current!.focus()
    getSelection()?.removeAllRanges()
    getSelection()?.addRange(range)
    remember()
  }
  const insert = (path: string) => {
    const field = box.current!
    field.focus()
    const range = caret.current && field.contains(caret.current.startContainer) ? caret.current : document.createRange()
    if (range !== caret.current) {
      range.selectNodeContents(field)
      range.collapse(false)
    }
    range.deleteContents()
    const el = pill(path)
    range.insertNode(el)
    range.setStartAfter(el)
    range.collapse(true)
    caret.current = range
    inserted.current = true
    read()
    restore()
  }

  return (
    <div className={cn('relative', className)}>
      <div
        ref={box}
        role="textbox"
        aria-label={label}
        aria-multiline={rows > 1}
        aria-invalid={invalid || undefined}
        contentEditable={readOnly ? false : 'plaintext-only'}
        suppressContentEditableWarning
        spellCheck
        data-placeholder={placeholder}
        onInput={read}
        onFocus={restore}
        onBlur={remember}
        onKeyUp={remember}
        onMouseDown={() => (inserted.current = false)}
        onMouseUp={remember}
        onClick={step}
        onKeyDown={(e) => {
          inserted.current = false
          if (rows === 1 && e.key === 'Enter') e.preventDefault()
        }}
        style={{ minHeight: rows > 1 ? rows * 21 + 20 : undefined }}
        className={cn(fieldClass, 'whitespace-pre-wrap break-words py-2.5 pr-11 leading-[21px] empty:before:pointer-events-none empty:before:text-muted-foreground/70 empty:before:content-[attr(data-placeholder)] pointer-coarse:text-[16px]', fieldClassName)}
      />
      {tokens.length > 0 && !readOnly && (
        <Menu
          align="end"
          finalFocus={box}
          trigger={
            <button type="button" aria-label="Insérer une information" title="Insérer une information" onMouseDown={(e) => e.preventDefault()} className="press absolute right-1.5 top-1 flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground max-lg:size-9">
              <Icon name="userPlus" size={17} />
            </button>
          }
        >
          {tokens.map((t) => (
            <MenuItem key={t.path} onClick={() => insert(t.path)}>{t.label}</MenuItem>
          ))}
        </Menu>
      )}
    </div>
  )
}
