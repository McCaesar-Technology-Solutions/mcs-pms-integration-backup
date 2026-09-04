import { redirect } from 'next/navigation'
import { getVerifiedProfile } from '@/lib/auth/get-profile'
import { AppShell } from '@/components/dashboard/app-shell'
import { StaffShellErrorBoundary } from '@/components/errors/staff-shell-error-boundary'
import { managerNavigation } from '@/lib/navigation'
import { createClient } from '@/lib/supabase/server'
import { getOccupancyToday, type OccupancyToday } from '@/lib/data/occupancy'
import { getNavBadgeMap } from '@/lib/data/staff-alerts'
import { isDemoMode, getDemoProductName } from '@/lib/demo/enabled'

function applyBadges<T extends { href: string; badge?: number }>(
  items: T[],
  badges: Record<string, number>,
): T[] {
  return items.map((item) => ({
    ...item,
    badge: badges[item.href] && badges[item.href] > 0 ? badges[item.href] : undefined,
  }))
}

export default async function ManagerLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const demo = isDemoMode()
  let profile
  try {
    profile = await getVerifiedProfile()
  } catch (err) {
    console.error('[manager layout] getVerifiedProfile failed:', err)
    redirect(demo ? '/' : '/login')
  }

  if (!profile || profile.role !== 'manager') {
    redirect(demo ? '/' : '/login')
  }

  let navigation = managerNavigation.map((item) => ({ ...item }))
  let occupancyToday: OccupancyToday | undefined

  if (profile.hotel_id) {
    try {
      const supabase = await createClient()
      const [badges, occupancy] = await Promise.all([
        getNavBadgeMap(),
        getOccupancyToday(supabase, profile.hotel_id),
      ])
      navigation = applyBadges(navigation, badges)
      occupancyToday = occupancy
    } catch (err) {
      console.error('[manager layout] badge/occupancy load failed:', err)
    }
  }

  return (
    <StaffShellErrorBoundary boundary="manager/shell" homeHref="/manager/dashboard">
      <AppShell
        navigation={navigation}
        profile={profile}
        enableRealtime={!demo}
        occupancyToday={occupancyToday}
        demoMode={demo}
        productName={demo ? getDemoProductName() : 'MOJO'}
      >
        {children}
      </AppShell>
    </StaffShellErrorBoundary>
  )
}
