import { redirect } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { HousekeepingKanban } from '@/components/dashboard/housekeeping-kanban'
import { MobileRealtimeShell } from '@/components/realtime/mobile-realtime-shell'
import { getVerifiedProfile } from '@/lib/auth/get-profile'
import { getDashboardData } from '@/lib/data/dashboard'
import { getStaffData } from '@/lib/data/staff'
import { getHousekeepingTasks } from '@/lib/data/housekeeping'
import { getActiveHotelName } from '@/lib/data/settings'
import { loginPath } from '@/lib/auth/paths'

export default async function MobileHousekeepingPage() {
  const profile = await getVerifiedProfile()
  if (!profile) redirect(loginPath())

  if (profile.role === 'technician') {
    redirect('/technician/tasks')
  }

  if (!profile.hotel_id || !['owner', 'manager', 'receptionist'].includes(profile.role)) {
    redirect(loginPath())
  }

  const [{ roomOptions }, { staff }, tasks, hotelName] = await Promise.all([
    getDashboardData(),
    getStaffData(),
    getHousekeepingTasks(),
    getActiveHotelName(),
  ])

  const assignableStaff = staff
    .filter((s) => s.is_active !== false)
    .map((s) => ({ id: s.id, name: s.name }))

  const backHref =
    profile.role === 'owner'
      ? '/owner/dashboard'
      : profile.role === 'receptionist'
        ? '/receptionist/dashboard'
        : '/manager/housekeeping'

  return (
    <div className="mx-auto min-h-dvh max-w-lg p-4 pb-8">
      <div className="mb-4 flex items-center gap-3">
        <Link
          href={backHref}
          className="inline-flex items-center gap-1 rounded-lg bg-secondary px-3 py-2 text-sm font-semibold"
        >
          <ArrowLeft className="h-4 w-4" />
          Back
        </Link>
        <div>
          <h1 className="text-lg font-semibold">Housekeeping</h1>
          <p className="text-xs text-muted-foreground">Mobile task board</p>
        </div>
      </div>

      <MobileRealtimeShell hotelId={profile.hotel_id}>
        <HousekeepingKanban
          tasks={tasks}
          rooms={roomOptions}
          staff={assignableStaff}
          canManage={['owner', 'manager', 'receptionist'].includes(profile.role)}
          currentUserId={profile.id}
          hotelName={hotelName}
        />
      </MobileRealtimeShell>
    </div>
  )
}
