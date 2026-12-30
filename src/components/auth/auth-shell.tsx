import Link from 'next/link'
import { WhatoozLogo } from '@/components/ui/whatooz-logo'

/** One narrow column: logo, question, form. Shared by every page outside the dashboard. */
export function AuthShell({ title, text, children, footer }: { title: string; text?: React.ReactNode; children?: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-5 py-10">
      <div className="w-full max-w-sm animate-in-up">
        <Link href="/" aria-label="Accueil" className="mx-auto block w-fit">
          <WhatoozLogo size="lg" />
        </Link>
        <h1 className="mt-8 text-center text-[27px] font-semibold leading-tight">{title}</h1>
        {text && <p className="mx-auto mt-2.5 max-w-xs text-center text-[15px] leading-relaxed text-muted-foreground">{text}</p>}
        {children && <div className="mt-8 [&_input]:bg-card [&_select]:bg-card">{children}</div>}
        {footer && <div className="mt-6 text-center text-[14px] text-muted-foreground">{footer}</div>}
      </div>
    </main>
  )
}

export const authLink = 'font-medium text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground'
