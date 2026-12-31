import Link from 'next/link'
import { WhatoozLogo } from '@/components/ui/whatooz-logo'
import { Buddy, type Mood } from './buddy'

/** One question on a card, held by the bubble of the logo. Shared by every page outside the dashboard. */
export function AuthShell({ title, text, children, footer, mood }: { title: string; text?: React.ReactNode; children?: React.ReactNode; footer?: React.ReactNode; mood?: Mood }) {
  return (
    <main className="relative flex min-h-dvh flex-col items-center justify-center overflow-clip px-4 pb-8 pt-16 [--d:138vw] sm:py-8 sm:[--d:clamp(600px,88dvh,880px)]">
      <Link href="/" aria-label="Accueil" className="absolute left-5 top-5 z-10 sm:left-8 sm:top-7">
        <WhatoozLogo size="lg" />
      </Link>
      <div className="relative w-full max-w-[400px] pt-[calc(var(--d)*0.25)]">
        <Buddy mood={mood} className="absolute left-1/2 top-0 w-(--d) max-w-none -translate-x-1/2" />
        <div className="relative animate-in-up rounded-[28px] bg-card px-5 py-7 shadow-[0_24px_60px_-20px_rgb(60_15_0/0.45)] sm:px-8 sm:py-8">
          <h1 className="text-center text-[30px] font-bold leading-[1.1]">{title}</h1>
          {text && <p className="mx-auto mt-2.5 max-w-xs text-center text-[15px] leading-relaxed text-muted-foreground">{text}</p>}
          {children && <div className="mt-6">{children}</div>}
          {footer && <div className="mt-5 text-center text-[14px] text-muted-foreground">{footer}</div>}
        </div>
      </div>
    </main>
  )
}

export const authLink = 'font-medium text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground'
