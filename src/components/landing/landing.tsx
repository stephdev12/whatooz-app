'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { AnimatePresence, motion, useScroll, useTransform, type MotionValue } from 'framer-motion'
import { Check, Plus } from 'lucide-react'
import { buttonClass } from '@/components/ui/button'
import { Chip } from '@/components/ui/page'
import { WhatoozLogo } from '@/components/ui/whatooz-logo'
import { INCLUDED, PLANS_CONFIG, PUBLIC_PLAN_CODES, TRIAL_DAYS } from '@/lib/plans'
import { cn } from '@/lib/utils'
import { Demo } from './demo'
import './landing.css'

const CONTACT = 'mailto:contact@onlice.com'
const STORY = 'Vos clients écrivent à toute heure. Whatooz leur répond, montre vos produits, encaisse, et vous laisse la main quand il le faut.'
const QUESTIONS = [
  ['Comment se passe l’essai ?', `Vous avez ${TRIAL_DAYS} jours avec le forfait Growth, sans carte bancaire. Ensuite, vous choisissez un forfait ou vous arrêtez : rien n’est prélevé tout seul.`],
  ['Mon numéro risque-t-il d’être bloqué ?', 'Whatooz passe par l’API officielle de WhatsApp, pas par un robot caché. Meta peut quand même limiter un numéro que beaucoup de clients signalent : écrivez à ceux qui l’ont accepté.'],
  ['Qu’est-ce que je paie en plus ?', 'Meta facture certains messages, surtout les modèles, directement sur votre compte Meta. Whatooz retient 2,5 % sur les paiements encaissés par votre boutique.'],
  ['Faut-il savoir coder ?', 'Non. Vous assemblez des étapes à l’écran, ou vous demandez à votre IA de le faire.'],
  ['Peut-on répondre à plusieurs ?', 'Oui. Toute l’équipe partage la même messagerie, et chacun voit qui s’occupe de quoi.'],
]

export function Landing({ signedIn }: { signedIn: boolean }) {
  const start = signedIn ? '/dashboard' : '/register'
  const startLabel = signedIn ? 'Ouvrir Whatooz' : 'Essayer gratuitement'
  return (
    <div id="haut">
      <Nav signedIn={signedIn} start={start} />

      <main>
        <section className="landscape px-4 pb-10 pt-28 sm:pb-20 sm:pt-40">
          <Layer name="far" /><Layer name="mid" />
          <div className="relative z-[2] mx-auto max-w-3xl text-center">
            <h1 className="enter text-[clamp(31px,8.4vw,72px)] font-semibold leading-[1.04] tracking-[-0.04em]">Votre WhatsApp vend.<br /><span className="text-[#ff9d6c]">Vous gardez la main.</span></h1>
            <p className="enter mx-auto mt-5 max-w-xl text-pretty text-[16px] leading-relaxed text-white/75 [animation-delay:80ms] sm:text-[18px]">Messages, commandes et paiements au même endroit. L’assistant répond à vos clients, et votre propre IA peut tout piloter.</p>
            <div className="enter mt-7 [animation-delay:160ms]">
              <Link href={start} className={cn(buttonClass('brand', 'lg'), 'px-7')}>{startLabel}</Link>
              {!signedIn && <p className="mt-3 text-[13px] text-white/55">{TRIAL_DAYS} jours, sans carte bancaire</p>}
            </div>
          </div>
          <img src="/images/messagerie.webp" alt="La messagerie de Whatooz" width={2560} height={1440} fetchPriority="high" className="enter relative z-[3] mx-auto mt-12 w-full max-w-5xl rounded-xl shadow-[0_24px_60px_rgb(0_0_0/0.55)] ring-1 ring-white/10 [animation-delay:240ms] sm:mt-20 sm:rounded-2xl" />
          <Layer name="front" />
          <div className="ground" />
        </section>

        <Story />

        <section id="fonctions" className="mx-auto max-w-6xl scroll-mt-20 px-5 py-24 sm:py-32">
          <h2 className="mb-10 max-w-xl text-[clamp(28px,4vw,44px)] font-semibold leading-[1.1] tracking-[-0.03em] sm:mb-14">Une seule conversation, du bonsoir au paiement.</h2>
          <Demo />
        </section>

        <section id="tarifs" className="mx-auto max-w-6xl scroll-mt-20 px-5 py-24 sm:py-32">
          <h2 className="text-[clamp(28px,4vw,44px)] font-semibold leading-[1.1] tracking-[-0.03em]">Un prix par mois. C’est tout.</h2>
          <p className="mt-3 text-[16px] text-muted-foreground">{TRIAL_DAYS} jours pour essayer, sans engagement ensuite.</p>
          <div className="mt-10 grid gap-3 lg:grid-cols-3">
            {PUBLIC_PLAN_CODES.map((c) => PLANS_CONFIG[c]).filter((p) => p.priceFcfa !== 'custom').map((p) => (
              <div key={p.code} className="flex flex-col rounded-3xl bg-card p-7 shadow-card">
                <div className="flex items-center justify-between"><h3 className="text-[17px] font-semibold">{p.name}</h3>{p.popular && <Chip tone="brand">Conseillé</Chip>}</div>
                <p className="mt-1 text-[14px] text-muted-foreground">{p.tagline}</p>
                <p className="mt-6 text-[36px] font-semibold leading-none tracking-tight tabular-nums">{p.priceDisplay}</p>
                <p className="mt-2 text-[13px] text-muted-foreground">{p.period}</p>
                <ul className="mb-7 mt-6 flex flex-1 flex-col gap-2.5 text-[14.5px]">{p.highlights.map((h) => <li key={h} className="flex gap-2.5"><Check className="mt-[3px] size-4 shrink-0 text-muted-foreground" />{h}</li>)}</ul>
                <Link href={signedIn ? '/dashboard/settings/billing' : '/register'} className={buttonClass(p.popular ? 'default' : 'secondary', 'lg')}>{signedIn ? `Choisir ${p.name}` : 'Commencer l’essai'}</Link>
              </div>
            ))}
          </div>
          <div className="mt-8 flex flex-col gap-6 px-1 text-[14px] text-muted-foreground sm:flex-row sm:justify-between">
            <p className="max-w-2xl text-pretty leading-relaxed"><span className="font-medium text-foreground">Partout :</span> {INCLUDED.join(' · ')}</p>
            <p className="shrink-0">Des besoins particuliers ? <a href={CONTACT} className="font-medium text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground">Écrivez-nous</a></p>
          </div>
        </section>

        <section id="questions" className="mx-auto max-w-3xl scroll-mt-20 px-5 pb-28 sm:pb-36">
          <h2 className="mb-6 text-[clamp(26px,3.4vw,36px)] font-semibold tracking-[-0.03em]">Questions</h2>
          <div className="divide-y rounded-3xl bg-card shadow-card">{QUESTIONS.map(([q, a]) => <Question key={q} question={q} answer={a} />)}</div>
        </section>
      </main>

      <footer className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-7 gap-y-4 px-5 pb-10 text-[14px] text-muted-foreground">
        <WhatoozLogo size="sm" className="max-sm:w-full" />
        <span className="flex-1">© {new Date().getFullYear()} Onlice</span>
        <Link href="/terms" className="hover:text-foreground">Conditions</Link>
        <Link href="/privacy" className="hover:text-foreground">Confidentialité</Link>
        <a href={CONTACT} className="hover:text-foreground">Contact</a>
      </footer>
    </div>
  )
}

const Layer = ({ name }: { name: 'far' | 'mid' | 'front' }) => <div className={`layer layer-${name}`} aria-hidden><img src={`/images/stage-landscape-${name}.webp`} alt="" /></div>

/** Dark over the landscape, then the colours of the page. */
function Nav({ signedIn, start }: { signedIn: boolean; start: string }) {
  const [past, setPast] = useState(false)
  useEffect(() => {
    const see = () => setPast(window.scrollY > window.innerHeight * 0.9)
    see()
    addEventListener('scroll', see, { passive: true })
    return () => removeEventListener('scroll', see)
  }, [])
  const link = cn('rounded-full px-3.5 py-2 text-[14px] font-medium transition-colors duration-200', past ? 'text-muted-foreground hover:text-foreground' : 'text-white/70 hover:text-white')
  return (
    <header className={cn('fixed inset-x-3 top-3 z-50 mx-auto flex h-14 max-w-3xl items-center gap-1 rounded-full pl-5 pr-2 backdrop-blur-xl transition-[background-color,box-shadow] duration-300', past ? 'bg-card/85 shadow-float' : 'bg-white/8 ring-1 ring-white/10')}>
      <a href="#haut" aria-label="Haut de page" className="mr-2"><WhatoozLogo size="sm" variant={past ? 'auto' : 'dark'} /></a>
      <a href="#fonctions" className={cn(link, 'max-sm:hidden')}>Fonctions</a>
      <a href="#tarifs" className={cn(link, 'max-sm:hidden')}>Tarifs</a>
      <span className="flex-1" />
      {!signedIn && <Link href="/login" className={link}>Connexion</Link>}
      <Link href={start} className={cn(buttonClass(past ? 'default' : 'secondary'), !past && 'bg-white text-[#171717] hover:bg-white/90')}>{signedIn ? 'Ouvrir' : 'Essayer'}</Link>
    </header>
  )
}

/** One sentence that lights up word by word as it is read. */
function Story() {
  const box = useRef<HTMLElement>(null)
  const { scrollYProgress } = useScroll({ target: box, offset: ['start 0.8', 'end 0.6'] })
  const words = STORY.split(' ')
  return (
    <section ref={box} className="bg-[#0a0a0a] px-6 pb-28 pt-24 text-[#fafafa] sm:pb-44 sm:pt-36">
      <p className="mx-auto max-w-3xl text-[clamp(24px,3.6vw,40px)] font-medium leading-[1.3] tracking-[-0.025em]">
        {words.map((w, i) => <Word key={i} text={w} progress={scrollYProgress} from={i / words.length} to={(i + 1) / words.length} />)}
      </p>
    </section>
  )
}

function Word({ text, progress, from, to }: { text: string; progress: MotionValue<number>; from: number; to: number }) {
  const opacity = useTransform(progress, [from, to], [0.22, 1])
  return <motion.span style={{ opacity }} className={cn(text === 'Whatooz' && 'text-brand')}>{text} </motion.span>
}

function Question({ question, answer }: { question: string; answer: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div>
      <h3 className="tracking-normal"><button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-4 px-6 py-5 text-left text-[16px] font-medium"><span className="flex-1">{question}</span><Plus className={cn('size-5 shrink-0 text-muted-foreground transition-transform duration-200 ease-out', open && 'rotate-45')} /></button></h3>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ type: 'spring', duration: 0.35, bounce: 0 }} className="overflow-hidden">
            <p className="max-w-2xl px-6 pb-6 text-[15px] leading-relaxed text-muted-foreground">{answer}</p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
