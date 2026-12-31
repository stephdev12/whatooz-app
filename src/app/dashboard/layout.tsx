'use client'

import { useEffect } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { SubscriptionGate } from '@/components/billing/subscription-gate'
import { OnboardingFlow } from '@/components/onboarding/onboarding-flow'
import { LiveProvider } from '@/components/shell/live'
import { Sidebar } from '@/components/shell/sidebar'
import { TabBar } from '@/components/shell/tab-bar'
import { WhatoozLogo } from '@/components/ui/whatooz-logo'
import { AuthProvider, useAuth } from '@/hooks/use-auth'
import { OrganizationProvider, useOrganization } from '@/hooks/use-organization'

function Shell({ children }: { children: React.ReactNode }) {
  const { user, loading: authLoading } = useAuth()
  const { activeOrganization, loading: orgLoading } = useOrganization()
  const router = useRouter()
  const pathname = usePathname()

  useEffect(() => {
    if (!authLoading && !user) router.push('/login')
  }, [user, authLoading, router])

  if (authLoading || (user && orgLoading)) {
    return (
      <div className="flex h-dvh items-center justify-center" role="status" aria-label="Chargement">
        <WhatoozLogo size="lg" className="animate-pulse" />
      </div>
    )
  }
  if (!user) return null
  if (!activeOrganization) return <OnboardingFlow />

  // Editors use the whole screen
  const fullScreen = /^\/dashboard\/((automations\/builder|flows|campaigns|templates)\/.|welcome)/.test(pathname)
  // An open conversation takes the whole phone, tab bar included
  const inbox = pathname === '/dashboard/inbox'

  return (
    <LiveProvider>
      <div className="flex h-dvh overflow-hidden">
        {!fullScreen && <Sidebar />}
        <div className="relative flex min-w-0 flex-1 flex-col">
          <SubscriptionGate compact={fullScreen || inbox} />
          {/* A new key per workspace: nothing of the previous one stays on screen */}
          <main key={activeOrganization.id} className={fullScreen || inbox ? 'min-h-0 flex-1' : 'min-h-0 flex-1 overflow-y-auto'}>
            {children}
          </main>
        </div>
        {!fullScreen && <TabBar />}
      </div>
    </LiveProvider>
  )
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <OrganizationProvider>
        <Shell>{children}</Shell>
      </OrganizationProvider>
    </AuthProvider>
  )
}
