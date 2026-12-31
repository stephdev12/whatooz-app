'use client'

import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import css from './buddy.module.css'

export type Mood = 'sad' | 'happy'
type Look = 'calm' | 'shut' | 'wide' | 'blink' | Mood

/** Seen once, it no longer makes an entrance from one page to the next */
let arrived = false

const clamp = (n: number, max: number) => Math.max(-max, Math.min(max, n))
const isField = (el: Element | null): el is HTMLInputElement => el instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit'].includes(el.type)

/**
 * The orange bubble of the logo, with eyes. It looks at the pointer, then at what is typed,
 * and shuts its eyes on a password. It listens to the page itself: forms have nothing to wire but the mood.
 */
export function Buddy({ mood, className }: { mood?: Mood; className?: string }) {
  const svg = useRef<SVGSVGElement>(null)
  const face = useRef<SVGGElement>(null)
  const [entrance, setEntrance] = useState(true)
  const [look, setLook] = useState<Exclude<Look, Mood>>('calm')
  const [poked, setPoked] = useState(false)
  const [moved, setMoved] = useState(false)

  useEffect(() => {
    if (arrived) setEntrance(false)
    arrived = true
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    let timer: ReturnType<typeof setTimeout>

    const turn = (x: number, y: number) => {
      if (face.current) face.current.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`
    }
    /** Eyes toward a point of the screen */
    const watch = (x: number, y: number) => {
      const box = svg.current?.getBoundingClientRect()
      if (!box || still) return
      const dx = x - (box.left + box.width / 2)
      const dy = y - (box.top + box.height * 0.13)
      const far = Math.hypot(dx, dy) || 1
      const pull = Math.min(1, far / 260)
      turn(clamp((dx / far) * pull * 46, 46), clamp((dy / far) * pull * 18, 18))
    }
    /** What the focused field asks for */
    const read = () => {
      const el = document.activeElement
      if (!isField(el)) return setLook('calm')
      const secret = el.dataset.secret !== undefined
      setLook(secret ? (el.type === 'password' ? 'shut' : 'wide') : 'calm')
      const box = el.getBoundingClientRect()
      watch(box.left + Math.min(box.width, 14 + el.value.length * 7.5), box.top + box.height / 2)
    }
    const type = () => {
      setMoved(true)
      read()
    }
    const later = () => requestAnimationFrame(read)
    const point = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && !isField(document.activeElement)) watch(e.clientX, e.clientY)
    }
    const blink = () => {
      timer = setTimeout(() => {
        setLook((now) => (now === 'calm' ? 'blink' : now))
        setTimeout(() => setLook((now) => (now === 'blink' ? 'calm' : now)), 130)
        // Nobody around: it looks elsewhere for a moment
        if (Math.random() < 0.35 && !isField(document.activeElement) && matchMedia('(hover: none)').matches) turn(Math.random() * 70 - 35, Math.random() * 24 - 8)
        blink()
      }, 2200 + Math.random() * 3200)
    }

    read()
    if (!still) blink()
    document.addEventListener('focusin', read)
    document.addEventListener('focusout', later)
    document.addEventListener('input', type)
    document.addEventListener('click', later)
    window.addEventListener('pointermove', point, { passive: true })
    return () => {
      clearTimeout(timer)
      document.removeEventListener('focusin', read)
      document.removeEventListener('focusout', later)
      document.removeEventListener('input', type)
      document.removeEventListener('click', later)
      window.removeEventListener('pointermove', point)
    }
  }, [])

  // A refusal is over as soon as the person writes again
  useEffect(() => setMoved(false), [mood])

  useEffect(() => {
    if (!poked) return
    const timer = setTimeout(() => setPoked(false), 900)
    return () => clearTimeout(timer)
  }, [poked])

  const shown: Look = poked ? 'happy' : ((!moved && mood) || look)
  return (
    <svg ref={svg} viewBox="98 71 544 578" aria-hidden className={cn('pointer-events-none overflow-visible', className)}>
      <g className={cn(css.stage, entrance && css.arrive)} data-look={shown}>
        <g className={css.jump}>
          <g className={css.body}>
            <path
              className="pointer-events-auto fill-brand"
              onPointerDown={() => setPoked(true)}
              d="M290 603C254 596 228 647 180 647H142C118 647 108 614 124 592C140 568 168 545 146 497A272 272 0 1 1 290 603Z"
            />
            <g ref={face} className={css.face}>
              <Eye x={322} />
              <Eye x={418} right />
            </g>
          </g>
        </g>
      </g>
    </svg>
  )
}

function Eye({ x, right }: { x: number; right?: boolean }) {
  const id = `eye-${x}`
  return (
    <g className={right ? css.right : undefined}>
      <clipPath id={id}>
        <rect x={x - 27} y={104} width={54} height={76} />
      </clipPath>
      <g className={css.eye}>
        <rect x={x - 19} y={110} width={38} height={62} rx={19} fill="#191918" />
        <circle className={css.glint} cx={x + 6} cy={127} r={5.5} fill="#fff" />
      </g>
      <g clipPath={`url(#${id})`}>
        <circle className={cn(css.cheek, 'fill-brand')} cx={x} cy={170} r={28} />
        <rect className={cn(css.lid, 'fill-brand')} x={x - 40} y={84} width={80} height={44} />
      </g>
      <path className={css.closed} d={`M${x - 20} 146Q${x} 164 ${x + 20} 146`} fill="none" stroke="#191918" strokeWidth={8} strokeLinecap="round" />
    </g>
  )
}
