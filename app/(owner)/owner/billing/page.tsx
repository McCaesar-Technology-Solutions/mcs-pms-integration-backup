import { BillingOverview } from '@/components/dashboard/billing-overview'
import { PaymentReconciliationPanel } from '@/components/dashboard/payment-reconciliation-panel'
import { PageHeader } from '@/components/dashboard/page-header'
import { PageTabShell } from '@/components/dashboard/page-tab-shell'
import { getInvoicesData } from '@/lib/data/billing'
import { getPaymentRecordsData, getPaymentReconciliationSummary } from '@/lib/data/payments'
import { getHotelExportInfo, getHotelTaxRates } from '@/lib/data/settings'
import { getProfile } from '@/lib/auth/get-profile'
import { isPaymentsEnabled } from '@/lib/payments/enabled'

export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; open?: string }>
}) {
  const { q, open } = await searchParams
  const paymentsEnabled = isPaymentsEnabled()
  const profile = await getProfile()
  const [invoices, hotel, taxRates, paymentSummary, paymentRecords] = await Promise.all([
    getInvoicesData(undefined, { includeId: open }),
    getHotelExportInfo(),
    profile?.hotel_id ? getHotelTaxRates(profile.hotel_id) : Promise.resolve(undefined),
    getPaymentReconciliationSummary(),
    getPaymentRecordsData(50),
  ])

  return (
    <div className="page-shell page-content-stack">
      <PageHeader
        badge="Finance"
        title="Billing & Invoices"
        description="Manage invoices, correct the guest name, due date, and VAT/GRA, reconcile payments, and monitor revenue collection."
      />

      <PageTabShell
        defaultTab="invoices"
        tabs={[
          { id: 'invoices', label: 'Invoices' },
          { id: 'reconciliation', label: 'Payment ledger' },
        ]}
        panels={{
          invoices: (
            <BillingOverview
              invoices={invoices}
              hotel={hotel}
              initialQuery={q}
              openInvoiceId={open}
              vatMode={hotel?.vatMode ?? 'exclusive'}
              taxRates={taxRates}
              onlinePaymentsEnabled={paymentsEnabled}
            />
          ),
          reconciliation: (
            <PaymentReconciliationPanel summary={paymentSummary} records={paymentRecords} />
          ),
        }}
      />
    </div>
  )
}
