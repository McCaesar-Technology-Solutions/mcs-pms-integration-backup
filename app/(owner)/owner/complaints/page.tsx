import { ComplaintsOwnerView } from '@/components/complaints/complaints-owner-view'
import { PageHeader } from '@/components/dashboard/page-header'
import { getActiveHotelName } from '@/lib/data/settings'

export default async function OwnerComplaintsPage() {
  const hotelName = await getActiveHotelName()
  return (
    <div className="page-shell page-content-stack">
      <PageHeader
        badge="Operations"
        title="Complaints"
        description="Full visibility into guest issues, technician invoices, and resolution progress."
      />
      <ComplaintsOwnerView hotelName={hotelName} />
    </div>
  )
}
