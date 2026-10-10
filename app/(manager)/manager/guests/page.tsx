import { GuestsTable } from '@/components/dashboard/guests-table'
import { PageHeader } from '@/components/dashboard/page-header'
import { WalkInCheckInCta } from '@/components/guest/walk-in-check-in-cta'
import { RegisterInHouseGuestCta } from '@/components/guest/register-in-house-guest'
import { PropertyPortalQrPanel } from '@/components/guest/property-portal-qr-panel'
import { getGuestsPage, parseGuestDirectoryFilter } from '@/lib/data/guests'
import { getActiveHotelCheckoutClock, getActiveHotelName } from '@/lib/data/settings'
import { parsePageParam } from '@/lib/data/pagination'

export default async function ManagerGuestsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; open?: string; page?: string; status?: string }>
}) {
  const { q, open, page: pageParam, status: statusParam } = await searchParams
  const page = parsePageParam(pageParam)
  const status = parseGuestDirectoryFilter(statusParam)
  const [guestsPage, hotelName, checkoutClock] = await Promise.all([
    getGuestsPage({ page, search: q, status }),
    getActiveHotelName(),
    getActiveHotelCheckoutClock(),
  ])

  return (
    <div className="page-shell page-content-stack">
      <PageHeader
        badge="CRM"
        title="Guests"
        description="In-house stays first, then past guests. Loyalty (first stay, returning, VIP) is separate from occupancy."
      />
      <PropertyPortalQrPanel />
      <RegisterInHouseGuestCta />
      <WalkInCheckInCta reservationsHref="/manager/reservations" />
      <GuestsTable
        guests={guestsPage.guests}
        initialSearch={q}
        openGuestId={open}
        staffRole="manager"
        serverPagination={{
          page: guestsPage.page,
          totalPages: guestsPage.totalPages,
          totalItems: guestsPage.totalCount,
          pageSize: guestsPage.pageSize,
        }}
        initialStatus={status}
        hotelName={hotelName}
        checkOutTime={checkoutClock.checkOutTime}
        timezone={checkoutClock.timezone}
      />
    </div>
  )
}
