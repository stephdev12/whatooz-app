'use client'

import { useTheme } from 'next-themes'
import { useRouter } from 'next/navigation'
import { ChevronsUpDown } from 'lucide-react'
import { Avatar } from '@/components/ui/avatar'
import { Icon } from '@/components/ui/icon'
import { Menu, MenuItem, MenuLabel, MenuSeparator } from '@/components/ui/menu'
import { useAuth } from '@/hooks/use-auth'
import { useOrganization } from '@/hooks/use-organization'
import { usePermissions } from '@/hooks/use-permissions'
import { isPlatformAdmin } from '@/lib/admin'

/** Workspace on screen, with everything about the account behind it. */
export function AccountMenu({ className }: { className?: string }) {
  const { user, signOut } = useAuth()
  const { activeOrganization, organizations, setActiveOrganization } = useOrganization()
  const { resolvedTheme, setTheme } = useTheme()
  const router = useRouter()
  const { isAdmin } = usePermissions()
  const dark = resolvedTheme === 'dark'

  return (
    <Menu
      align="start"
      className="w-64"
      trigger={
        <button type="button" className={`press flex w-full items-center gap-2.5 rounded-2xl p-2 text-left hover:bg-foreground/5 ${className ?? ''}`}>
          <Avatar name={activeOrganization?.name} src={activeOrganization?.logo_url} size={32} className="rounded-[10px]" />
          <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{activeOrganization?.name}</span>
          <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" />
        </button>
      }
    >
      {organizations.length > 1 && (
        <>
          <MenuLabel>Espaces</MenuLabel>
          {organizations.map((o) => (
            <MenuItem key={o.organization_id} checked={o.organization_id === activeOrganization?.id} onClick={() => setActiveOrganization(o.organization_id)}>
              <Avatar name={o.organization.name} src={o.organization.logo_url} size={22} className="rounded-md" />
              <span className="truncate">{o.organization.name}</span>
            </MenuItem>
          ))}
          <MenuSeparator />
        </>
      )}
      {isAdmin && (
        <>
          <MenuItem onClick={() => router.push('/dashboard/team?inviter=1')}>
            <Icon name="userPlus" size={18} />
            Inviter un collègue
          </MenuItem>
          <MenuItem onClick={() => router.push('/dashboard/settings/numbers')}>
            <Icon name="phone" size={18} />
            Numéros WhatsApp
          </MenuItem>
          <MenuSeparator />
        </>
      )}
      <MenuLabel>{user?.email}</MenuLabel>
      <MenuItem closeOnClick={false} onClick={() => setTheme(dark ? 'light' : 'dark')}>
        <Icon name={dark ? 'sun' : 'moon'} size={18} />
        {dark ? 'Thème clair' : 'Thème sombre'}
      </MenuItem>
      <MenuItem onClick={() => router.push('/dashboard/settings')}>
        <Icon name="settings" size={18} />
        Réglages
      </MenuItem>
      {isPlatformAdmin(user?.email) && (
        <MenuItem onClick={() => router.push('/dashboard/admin')}>
          <Icon name="admin" size={18} />
          Administration
        </MenuItem>
      )}
      <MenuSeparator />
      <MenuItem onClick={() => void signOut()}>
        <Icon name="logout" size={18} />
        Se déconnecter
      </MenuItem>
    </Menu>
  )
}
