import type { Metadata, Viewport } from 'next'
import './globals.css'
import { Inter } from 'next/font/google'
import { Pwa } from '@/components/pwa'
import { ThemeProvider } from '@/components/theme-provider'
import { Toaster } from 'sonner'

const inter = Inter({ subsets: ['latin', 'latin-ext'], variable: '--font-inter', display: 'swap' })

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f4f4f2' },
    { media: '(prefers-color-scheme: dark)', color: '#101010' },
  ],
}

export const metadata: Metadata = {
  title: 'Whatooz — Automatisation WhatsApp en Afrique',
  description:
    'Whatooz par Onlice — La plateforme premium d\'automatisation WhatsApp en Afrique. Gérez vos conversations, templates et campagnes depuis une interface épurée.',
  keywords: [
    'automatisation WhatsApp',
    'whatooz',
    'onlice',
    'CRM WhatsApp',
    'WhatsApp Business API',
    'Afrique',
  ],
  authors: [{ name: 'Onlice' }],
  openGraph: {
    title: 'Whatooz — Automatisation WhatsApp en Afrique',
    description:
      'La plateforme premium d\'automatisation WhatsApp en Afrique par Onlice.',
    url: 'https://www.whatooz.space',
    siteName: 'Whatooz',
    type: 'website',
    images: [
      {
        url: '/logo_white.png',
        width: 1200,
        height: 630,
        alt: 'Whatooz Logo',
      }
    ]
  },
  appleWebApp: { capable: true, title: 'Whatooz', statusBarStyle: 'default' },
}

/** Runs before React: the browser may offer the installation while the page is still loading. */
const CATCH_INSTALL = `addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__install=e;dispatchEvent(new Event('whatooz:install'))});addEventListener('appinstalled',function(){window.__install=null;dispatchEvent(new Event('whatooz:install'))})`

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" className={inter.variable} suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://api.fontshare.com" crossOrigin="" />
        <link href="https://api.fontshare.com/v2/css?f[]=switzer@500,600,700&display=swap" rel="stylesheet" />
        <script dangerouslySetInnerHTML={{ __html: CATCH_INSTALL }} />
      </head>
      <body className="min-h-dvh bg-background text-foreground antialiased" suppressHydrationWarning>
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          {children}
          <Pwa />
          <Toaster
            position="top-center"
            toastOptions={{
              unstyled: true,
              classNames: {
                toast: 'mx-auto flex w-fit max-w-[min(420px,calc(100vw-32px))] items-start gap-2.5 rounded-2xl bg-popover px-4 py-3 text-[14px] font-medium text-foreground shadow-float [&_[data-icon]]:mt-px',
                description: 'mt-0.5 text-[13px] font-normal text-muted-foreground',
                success: '[&_[data-icon]]:text-success',
                error: '[&_[data-icon]]:text-destructive',
                actionButton: 'press ml-2 rounded-full bg-secondary px-3 py-1 text-[13px]',
              },
            }}
          />
        </ThemeProvider>
      </body>
    </html>
  )
}
