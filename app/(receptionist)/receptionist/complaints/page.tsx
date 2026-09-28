import { ComplaintsOwnerView } from '@/components/complaints/complaints-owner-view'
import { PageHeader } from '@/components/dashboard/page-header'
import { getActiveHotelName } from '@/lib/data/settings'

export default async function ReceptionistComplaintsPage() {
  const hotelName = await getActiveHotelName()
  return (
    <div className="page-shell page-content-stack">
      <PageHeader
        badge="Operations"
        title="Complaints"
        description="Log issues for guests and follow their progress through to resolution."
      />
      <ComplaintsOwnerView canLog canMessage hotelName={hotelName} />
    </div>
  )
}
