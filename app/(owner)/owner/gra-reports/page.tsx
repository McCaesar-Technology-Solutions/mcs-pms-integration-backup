import { GRAReportsView } from '@/components/dashboard/gra-reports-view'
import { PageHeader } from '@/components/dashboard/page-header'
import { getDashboardData } from '@/lib/data/dashboard'
import { computeGraReports, computeGraReportsSummary } from '@/lib/data/gra-reports'
import { getHotelExportInfo } from '@/lib/data/settings'

export default async function GRAReportsPage() {
  const [{ invoices }, hotel] = await Promise.all([getDashboardData(), getHotelExportInfo()])
  const reports = computeGraReports(invoices)
  const summary = computeGraReportsSummary(reports)

  return (
    <div className="page-shell page-content-stack">
      <PageHeader
        badge="Compliance"
        title="GRA Tax Reports"
        description="Invoice VAT and levies only — not payroll PAYE or SSNIT. Use Payroll for staff tax. Export periods for your accountant."
      />

      <GRAReportsView reports={reports} summary={summary} invoices={invoices} hotel={hotel} />
    </div>
  )
}
