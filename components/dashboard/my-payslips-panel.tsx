'use client'

import { useState } from 'react'
import { Download, FileText } from 'lucide-react'
import { toast } from 'sonner'
import { getPayslipExtras } from '@/app/actions/payroll'
import { downloadPayslipPdf } from '@/lib/payroll/payslip'
import { formatPeriodLabel } from '@/lib/payroll/calculate'
import { formatGhs, MONEY_CLASS } from '@/lib/format/money'
import type { PayRunLineRow, PayRunRow } from '@/lib/payroll/types'

type Slip = { line: PayRunLineRow; run: PayRunRow }

export function MyPayslipsPanel({
  hotelName,
  slips,
}: {
  hotelName: string
  slips: Slip[]
}) {
  const [pendingId, setPendingId] = useState<string | null>(null)

  async function download(slip: Slip) {
    setPendingId(slip.line.id)
    try {
      const extras = await getPayslipExtras(slip.line.id)
      await downloadPayslipPdf({
        hotel: { name: hotelName, address: null, city: null, region: null, vatRegistrationNumber: null },
        hotelName,
        run: slip.run,
        line: slip.line,
        momoLast4: extras.success ? extras.data?.momoLast4 : null,
        bankName: extras.success ? extras.data?.bankName : null,
        bankLast4: extras.success ? extras.data?.bankLast4 : null,
        ytdNet: extras.success ? (extras.data?.ytdNet ?? null) : null,
      })
    } catch {
      toast.error('Could not download payslip.')
    } finally {
      setPendingId(null)
    }
  }

  if (slips.length === 0) {
    return (
      <div className="surface-card px-4 py-10 text-center">
        <FileText className="mx-auto h-8 w-8 text-muted-foreground" />
        <p className="mt-3 text-sm font-medium text-foreground">No paid payslips yet</p>
        <p className="mt-1 text-xs text-muted-foreground">
          When payroll is marked paid, your slips appear here.
        </p>
      </div>
    )
  }

  return (
    <ul className="soft-list surface-card px-4 pb-4">
      {slips.map((slip) => {
        const period =
          slip.run.periodStart && slip.run.periodEnd
            ? formatPeriodLabel(slip.run.periodStart, slip.run.periodEnd)
            : 'Pay period'
        return (
          <li
            key={slip.line.id}
            className="soft-list-item flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div>
              <p className="text-sm font-medium text-foreground">{period}</p>
              <p className={`text-sm font-semibold ${MONEY_CLASS}`}>
                {formatGhs(slip.line.netPay)}
              </p>
            </div>
            <button
              type="button"
              disabled={pendingId === slip.line.id}
              onClick={() => void download(slip)}
              className="app-btn app-btn-secondary inline-flex items-center gap-1.5 text-xs disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              Download
            </button>
          </li>
        )
      })}
    </ul>
  )
}
