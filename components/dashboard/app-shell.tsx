'use client'

import dynamic from 'next/dynamic'
import { useEffect, useState } from 'react'
import Sidebar from '@/components/dashboard/sidebar'
import Topbar from '@/components/dashboard/topbar'
import type { NavItem, NavGroup } from '@/lib/navigation'
import type { Profile } from '@/types'
import type { OccupancyToday } from '@/lib/data/occupancy'
import { HotelRealtimeProvider } from '@/components/realtime/hotel-realtime'
import { ProfilePhoneBanner } from '@/components/dashboard/profile-phone-banner'
import { NavigationProgress } from '@/components/dashboard/navigation-progress'
import { hasPhoneNumber } from '@/lib/phone'

const CommandPaletteProvider = dynamic(
  () =>
    import('@/components/dashboard/command-palette').then((m) => ({
      default: m.CommandPaletteProvider,
    })),
  { ssr: false },
)

const HelpAssistant = dynamic(
  () => import('@/components/help/help-assistant').then((m) => ({ default: m.HelpAssistant })),
  { ssr: false },
)

interface AppShellProps {
  children: React.ReactNode
  navigation?: NavItem[]
  navGroups?: NavGroup[]
  profile?: Profile | null
  enableRealtime?: boolean
  occupancyToday?: OccupancyToday
  demoMode?: boolean
  productName?: string
}

export function AppShell({
  children,
  navigation,
  navGroups,
  profile,
  enableRealtime = false,
  occupancyToday,
  demoMode = false,
  productName,
}: AppShellProps) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false)

  useEffect(() => {
    document.body.style.overflow = mobileNavOpen ? 'hidden' : ''
    return () => {
      document.body.style.overflow = ''
    }
  }, [mobileNavOpen])

  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth >= 768) setMobileNavOpen(false)
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const content = (
    <CommandPaletteProvider profile={profile}>
    <>
      <NavigationProgress />
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[10001] focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-primary-foreground"
      >
        Skip to content
      </a>
      <div className="app-shell-layout flex h-dvh w-full overflow-hidden">
      <Sidebar
        mobileOpen={mobileNavOpen}
        onMobileClose={() => setMobileNavOpen(false)}
        navigation={navigation}
        navGroups={navGroups}
        occupancyToday={occupancyToday}
        productName={productName}
      />
      <main id="main-content" className="app-main h-dvh min-w-0 flex-1 overflow-y-auto">
        <Topbar
          onMenuOpen={() => setMobileNavOpen(true)}
          profile={profile}
          demoMode={demoMode}
        />
        {!demoMode && profile && !hasPhoneNumber(profile.phone) && profile.role !== 'technician' && (
          <ProfilePhoneBanner
            roleLabel={
              profile.role === 'owner'
                ? 'property owner'
                : profile.role === 'receptionist'
                  ? 'receptionist'
                  : 'manager'
            }
          />
        )}
        {children}
      </main>
      {profile?.role && <HelpAssistant role={profile.role} />}
    </div>
    </>
    </CommandPaletteProvider>
  )

  if (enableRealtime && profile?.hotel_id && !demoMode) {
    return (
      <HotelRealtimeProvider hotelId={profile.hotel_id} currentUserId={profile.id}>
        {content}
      </HotelRealtimeProvider>
    )
  }

  return content
}
