'use client'

import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, useInView, useReducedMotion } from 'framer-motion'
import { Check, CheckCheck } from 'lucide-react'
import { Icon, type IconName, type Tone } from '@/components/ui/icon'
import { cn } from '@/lib/utils'

interface Line {
  from: 'client' | 'shop'
  text?: string
  product?: { name: string; price: string }
  paid?: string
  /** What the assistant did, one line each */
  steps?: string[]
  buttons?: string[]
}
interface Scene {
  icon: IconName
  tone: Tone
  title: string
  text: string
  who: string
  lines: Line[]
}

const SCENES: Scene[] = [
  {
    icon: 'inbox',
    tone: 'green',
    title: 'Répondre',
    text: 'L’assistant répond avec vos vraies informations et passe la main dès qu’il faut quelqu’un.',
    who: 'Maison Awa',
    lines: [
      { from: 'client', text: 'Bonsoir, la robe Safi existe en 42 ?' },
      { from: 'shop', text: 'Bonsoir ! Oui, en rouge et en vert, à 28 000 FCFA. Laquelle vous plaît ?' },
      { from: 'client', text: 'La rouge. Vous livrez à Bonapriso ?' },
      { from: 'shop', text: 'Oui, demain matin. Junior prend la suite pour l’heure.' },
    ],
  },
  {
    icon: 'orders',
    tone: 'orange',
    title: 'Vendre',
    text: 'Vos produits, la commande et le paiement tiennent dans la même conversation.',
    who: 'Maison Awa',
    lines: [
      { from: 'shop', product: { name: 'Robe Safi rouge', price: '28 000 FCFA' } },
      { from: 'client', text: 'Je la prends.' },
      { from: 'shop', text: 'Voici le lien pour payer par mobile money.' },
      { from: 'shop', paid: '28 000 FCFA reçus' },
    ],
  },
  {
    icon: 'broadcast',
    tone: 'violet',
    title: 'Relancer',
    text: 'Une nouveauté, un panier oublié, un rappel : à la bonne personne, à la bonne heure.',
    who: 'Maison Awa',
    lines: [
      { from: 'shop', text: 'Bonjour Clarisse, les nouveaux sacs Nala sont arrivés. Je vous en garde un ?', buttons: ['Oui, le noir', 'Plus tard'] },
      { from: 'client', text: 'Oui, le noir' },
      { from: 'shop', text: 'C’est noté, il vous attend.' },
    ],
  },
  {
    icon: 'sparkle',
    tone: 'blue',
    title: 'Demander',
    text: 'Reliez Claude, ChatGPT ou Le Chat : votre IA crée, programme et analyse à votre place.',
    who: 'Votre IA',
    lines: [
      { from: 'client', text: 'Vendredi à 10 h, relance les clients qui n’ont rien commandé ce mois-ci.' },
      { from: 'shop', steps: ['Clients trouvés : 42', 'Modèle choisi : relance douce', 'Diffusion programmée : ven. 10:00'] },
      { from: 'shop', text: 'C’est prêt. Je vous montre le message avant l’envoi ?' },
    ],
  },
]

const WAIT = { client: 900, shop: 1500 }

/** Four short conversations that play by themselves, until someone picks one. */
export function Demo() {
  const [at, setAt] = useState(0)
  const [shown, setShown] = useState(0)
  const [picked, setPicked] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const visible = useInView(box, { amount: 0.4 })
  const still = useReducedMotion()
  const scene = SCENES[at]
  const next = scene.lines[shown]

  useEffect(() => {
    if (still) return setShown(scene.lines.length)
    if (!visible) return
    if (next) {
      const t = setTimeout(() => setShown((n) => n + 1), shown === 0 ? 350 : WAIT[next.from])
      return () => clearTimeout(t)
    }
    if (picked) return
    const t = setTimeout(() => {
      setAt((n) => (n + 1) % SCENES.length)
      setShown(0)
    }, 3600)
    return () => clearTimeout(t)
  }, [visible, next, shown, picked, still, scene])

  const pick = (i: number) => {
    setPicked(true)
    if (i === at) return
    setAt(i)
    setShown(0)
  }

  return (
    <div ref={box} className="grid items-center gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)] lg:gap-20">
      <div role="tablist" aria-label="Ce que fait Whatooz" className="no-scrollbar -mx-5 flex gap-1.5 overflow-x-auto px-5 lg:mx-0 lg:flex-col lg:gap-1 lg:px-0">
        {SCENES.map((s, i) => (
          <button key={s.title} role="tab" aria-selected={i === at} type="button" onClick={() => pick(i)} className="group relative shrink-0 rounded-full px-4 py-2.5 text-left lg:rounded-3xl lg:px-5 lg:py-4">
            {i === at && <motion.span layoutId="scene" transition={{ type: 'spring', duration: 0.4, bounce: 0 }} className="absolute inset-0 rounded-[inherit] bg-card shadow-card" />}
            <span className="relative flex items-center gap-2.5 lg:gap-3.5">
              <Icon name={s.icon} tone={i === at ? s.tone : undefined} size={22} />
              <span className={cn('text-[15px] font-semibold transition-colors lg:text-[19px]', i !== at && 'text-muted-foreground group-hover:text-foreground')}>{s.title}</span>
            </span>
            <AnimatePresence initial={false}>
              {i === at && (
                <motion.span initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ type: 'spring', duration: 0.4, bounce: 0 }} className="relative hidden overflow-hidden lg:block">
                  <span className="block pl-9 pt-1.5 text-[15px] leading-relaxed text-muted-foreground">{s.text}</span>
                </motion.span>
              )}
            </AnimatePresence>
          </button>
        ))}
      </div>
      <p className="-mt-1 min-h-[3lh] text-[15px] leading-relaxed text-muted-foreground sm:min-h-[2lh] lg:hidden">{scene.text}</p>

      <div className="flex h-[400px] flex-col overflow-hidden rounded-[32px] bg-card shadow-float" aria-live="off">
        <div className="flex items-center gap-3 px-5 pb-3 pt-4">
          <span className="flex size-9 items-center justify-center rounded-full bg-secondary"><Icon name={scene.icon} tone={scene.tone} size={20} /></span>
          <span className="text-[15px] font-semibold">{scene.who}</span>
        </div>
        <div className="flex flex-1 flex-col gap-2 px-4 pb-5 pt-1">
          <AnimatePresence mode="popLayout" initial={false}>
            {scene.lines.slice(0, shown).map((l, i) => (
              <motion.div key={`${at}-${i}`} layout="position" initial={{ opacity: 0, y: 14, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, transition: { duration: 0.12 } }} transition={{ type: 'spring', duration: 0.42, bounce: 0.12 }} style={{ originX: side(at, l) === 'right' ? 1 : 0 }} className={cn('flex', side(at, l) === 'right' && 'justify-end')}>
                <Bubble line={l} right={side(at, l) === 'right'} />
              </motion.div>
            ))}
            {next?.from === 'shop' && shown > 0 && (
              <motion.div key={`${at}-typing`} layout="position" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.08 } }} className={cn('flex', side(at, next) === 'right' && 'justify-end')}>
                <span className="flex h-9 items-center gap-1 rounded-2xl bg-secondary px-3.5">{[0, 1, 2].map((d) => <span key={d} className="size-1.5 animate-pulse rounded-full bg-muted-foreground/60" style={{ animationDelay: `${d * 160}ms` }} />)}</span>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  )
}

/** Seen from the shop, except when talking to one's own AI. */
const side = (scene: number, line: Line) => ((line.from === 'shop') === (scene !== 3) ? 'right' : 'left')

function Bubble({ line, right }: { line: Line; right: boolean }) {
  if (line.paid) return <span className="flex items-center gap-2 rounded-full bg-secondary py-1.5 pl-2 pr-3.5 text-[13.5px] font-medium"><Icon name="success" tone="green" size={20} />{line.paid}</span>
  if (line.steps)
    return (
      <ul className="stagger flex flex-col gap-1.5 py-1 text-[13.5px] text-muted-foreground">
        {line.steps.map((s) => <li key={s} className="flex items-center gap-2"><Check className="size-3.5 text-whatsapp" />{s}</li>)}
      </ul>
    )
  if (line.product)
    return (
      <span className="flex w-56 flex-col rounded-3xl bg-bubble-out p-1.5">
        <span className="flex h-28 items-center justify-center rounded-[18px] bg-card/70"><Icon name="product" tone="orange" size={38} /></span>
        <span className="px-2.5 pb-1.5 pt-2.5"><span className="block text-[14.5px] font-medium">{line.product.name}</span><span className="block text-[13px] tabular-nums opacity-70">{line.product.price}</span></span>
      </span>
    )
  return (
    <span className="flex max-w-[82%] flex-col gap-1">
      <span className={cn('rounded-[20px] px-3.5 py-2 text-[14.5px] leading-snug', right ? 'rounded-br-md bg-bubble-out' : 'rounded-bl-md bg-secondary')}>
        {line.text}
        {right && <CheckCheck className="ml-1.5 inline size-3.5 translate-y-0.5 text-[#3b9de4]" />}
      </span>
      {line.buttons && <span className="flex gap-1">{line.buttons.map((b) => <span key={b} className="flex-1 rounded-xl bg-secondary px-3 py-2 text-center text-[13px] font-medium text-whatsapp">{b}</span>)}</span>}
    </span>
  )
}
