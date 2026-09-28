import { PageHeader } from '@/components/dashboard/page-header'
import { StaffManager } from '@/components/dashboard/staff-manager'
import { getStaffData } from '@/lib/data/staff'
import { getActiveHotelName } from '@/lib/data/settings'

export default async function ManagerStaffPage() {
  const [{ profile, staff, invites }, hotelName] = await Promise.all([
    getStaffData(),
    getActiveHotelName(),
  ])

  return (
    <div className="page-shell page-content-stack">
      <PageHeader
        badge="Team"
        title="Team"
        description="Invite technicians and manage their access."
      />
      {profile ? (
        <StaffManager currentProfile={profile} staff={staff} invites={invites} hotelName={hotelName} />
      ) : (
        <p className="text-sm text-muted-foreground">Unable to load your team right now.</p>
      )}
    </div>
  )
}
