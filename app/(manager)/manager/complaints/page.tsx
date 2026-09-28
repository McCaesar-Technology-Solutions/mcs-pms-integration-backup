import { ComplaintsManager } from '@/components/complaints/complaints-manager'
import { PageHeader } from '@/components/dashboard/page-header'
import { getActiveHotelName } from '@/lib/data/settings'

export default async function ManagerComplaintsPage() {
  const hotelName = await getActiveHotelName()
  return (
    <div className="page-shell page-content-stack">
      <PageHeader
        badge="Operations"
        title="Complaints"
        description="Track guest issues, assign technicians, and approve completed work."
      />
      <ComplaintsManager hotelName={hotelName} />
    </div>
  )
}
