import { BillingOverview } from '@/components/dashboard/billing-overview'
import { PageHeader } from '@/components/dashboard/page-header'
import { getInvoicesData } from '@/lib/data/billing'
import { getHotelExportInfo, getHotelTaxRates } from '@/lib/data/settings'
import { getProfile } from '@/lib/auth/get-profile'
import { isPaymentsEnabled } from '@/lib/payments/enabled'

export default async function ManagerInvoicesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; open?: string }>
}) {
  const { q, open } = await searchParams
  const paymentsEnabled = isPaymentsEnabled()
  const profile = await getProfile()
  const [invoices, hotel, taxRates] = await Promise.all([
    getInvoicesData(undefined, { includeId: open }),
    getHotelExportInfo(),
    profile?.hotel_id ? getHotelTaxRates(profile.hotel_id) : Promise.resolve(undefined),
  ])

  return (
    <div className="page-shell page-content-stack">
      <PageHeader
        badge="Finance"
        title="Billing"
        description="Issue stay invoices, correct the guest name, due date, and VAT/GRA, record payments, and print guest bills. You can void a mistaken paid flag; refunds stay with the owner."
      />

      <BillingOverview
        invoices={invoices}
        hotel={hotel}
        initialQuery={q}
        openInvoiceId={open}
        vatMode={hotel?.vatMode ?? 'exclusive'}
        taxRates={taxRates}
        canRecordPayment
        canCreateInvoice
        canRefund={false}
        onlinePaymentsEnabled={paymentsEnabled}
      />
    </div>
  )
}
