import { redirect } from 'next/navigation'
import { getVerifiedProfile } from '@/lib/auth/get-profile'
import { loginPath, staffShellSession } from '@/lib/auth/paths'
import { AppShell } from '@/components/dashboard/app-shell'
import { StaffShellErrorBoundary } from '@/components/errors/staff-shell-error-boundary'
import { managerNavigation } from '@/lib/navigation'
import { createClient } from '@/lib/supabase/server'
import { getOccupancyToday, type OccupancyToday } from '@/lib/data/occupancy'
import { getNavBadgeMap } from '@/lib/data/staff-alerts'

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
  const shell = staffShellSession()
  let profile
  try {
    profile = await getVerifiedProfile()
  } catch (err) {
    console.error('[manager layout] getVerifiedProfile failed:', err)
    redirect(loginPath())
  }

  if (!profile || profile.role !== 'manager') {
    redirect(loginPath())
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
        enableRealtime={shell.enableRealtime}
        occupancyToday={occupancyToday}
        demoMode={shell.demoMode}
        productName={shell.productName}
      >
        {children}
      </AppShell>
    </StaffShellErrorBoundary>
  )
}
