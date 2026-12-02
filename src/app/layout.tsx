import type { Metadata } from 'next'
import './globals.css'
import '@/styles/bencho.css'
import '@/styles/chat-ui.css'
import { ThemeProvider } from '@/components/theme-provider'
import { Toaster } from 'sonner'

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
    url: 'https://whatooz.space',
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
  icons: {
    icon: '/logo_white.png',
    shortcut: '/logo_white.png',
    apple: '/logo_white.png',
  }
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="fr" suppressHydrationWarning>
      <head>
        <link
          href="https://api.fontshare.com/v2/css?f[]=switzer@400,500,600,700,800,900&display=swap"
          rel="stylesheet"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen bg-background text-foreground antialiased" suppressHydrationWarning>
        <ThemeProvider
          attribute="class"
          defaultTheme="dark"
          enableSystem
          disableTransitionOnChange
        >
          {children}
          <Toaster position="top-center" richColors closeButton theme="system" />
        </ThemeProvider>
      </body>
    </html>
  )
}
