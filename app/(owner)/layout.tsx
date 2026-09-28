import { redirect } from 'next/navigation'
import { getVerifiedProfile } from '@/lib/auth/get-profile'
import { loginPath, staffShellSession } from '@/lib/auth/paths'
import { AppShell } from '@/components/dashboard/app-shell'
import { StaffShellErrorBoundary } from '@/components/errors/staff-shell-error-boundary'
import { ownerNavigation, ownerNavGroups, type NavGroup } from '@/lib/navigation'
import { createClient } from '@/lib/supabase/server'
import { requiresOnboarding } from '@/lib/onboarding/state'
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

function applyBadgesToGroups(groups: NavGroup[], badges: Record<string, number>): NavGroup[] {
  return groups.map((group) => ({
    ...group,
    items: applyBadges(group.items, badges),
  }))
}

export default async function OwnerLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const shell = staffShellSession()
  let profile
  try {
    profile = await getVerifiedProfile()
  } catch (err) {
    console.error('[owner layout] getVerifiedProfile failed:', err)
    redirect(loginPath())
  }

  if (!profile || profile.role !== 'owner') {
    redirect(loginPath())
  }

  if (requiresOnboarding(profile)) {
    redirect('/get-started')
  }

  let navigation = ownerNavigation.map((item) => ({ ...item }))
  let navGroups = ownerNavGroups.map((g) => ({ ...g, items: g.items.map((i) => ({ ...i })) }))
  let occupancyToday: OccupancyToday | undefined

  if (profile.hotel_id) {
    try {
      const supabase = await createClient()
      const [badges, occupancy] = await Promise.all([
        getNavBadgeMap(),
        getOccupancyToday(supabase, profile.hotel_id),
      ])
      navigation = applyBadges(navigation, badges)
      navGroups = applyBadgesToGroups(navGroups, badges)
      occupancyToday = occupancy
    } catch (err) {
      console.error('[owner layout] badge/occupancy load failed:', err)
    }
  }

  return (
    <StaffShellErrorBoundary boundary="owner/shell" homeHref="/owner/dashboard">
      <AppShell
        navigation={navigation}
        navGroups={navGroups}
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
