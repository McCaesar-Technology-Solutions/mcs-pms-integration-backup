'use client'

import { useEffect, useState, useTransition } from 'react'
import { toast } from 'sonner'
import {
  getStayHistorySplitPreview,
  splitStayInvoicesFromStayHistory,
} from '@/app/actions/invoices'
import { stayInvoicePeriodDates } from '@/components/dashboard/stay-invoices-list'
import type { StayHistorySlice } from '@/lib/billing/stay-history-split'

export function StayHistorySplitPanel({
  reservationId,
  onSplit,
}: {
  reservationId: string
  onSplit: (invoiceId: string) => void
}) {
  const [slices, setSlices] = useState<StayHistorySlice[]>([])
  const [canSplit, setCanSplit] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [pending, startTransition] = useTransition()

  useEffect(() => {
    let cancelled = false
    void getStayHistorySplitPreview(reservationId).then((result) => {
      if (cancelled || !result.success) return
      setCanSplit(result.data.canSplit)
      setSlices(result.data.slices)
    })
    return () => {
      cancelled = true
    }
  }, [reservationId])

  if (!canSplit || slices.length < 2) return null

  function split() {
    startTransition(async () => {
      const result = await splitStayInvoicesFromStayHistory(reservationId)
      if (!result.success) {
        toast.error(result.error)
        return
      }
      toast.success(
        result.createdCount === 1
          ? 'Original stay invoice is printable again. Extra nights have their own invoice.'
          : `Original stay invoice is printable again. ${result.createdCount} extension invoices created.`,
      )
      setCanSplit(false)
      setConfirming(false)
      onSplit(result.invoiceId)
    })
  }

  return (
    <div className="space-y-2 rounded-xl surface-inset p-3">
      <p className="text-sm font-semibold text-foreground">Split invoices from stay history</p>
      <p className="text-xs text-muted-foreground">
        This stay was extended before unique extension invoices. History has the old check-out
        dates. Split keeps the original invoice number on the first period and creates a new
        invoice for each extra-nights period. Amounts are recalculated from today&apos;s room rate.
        Money already collected applies to the oldest bill first.
      </p>
      {!confirming ? (
        <button
          type="button"
          disabled={pending}
          onClick={() => setConfirming(true)}
          className="flex min-h-8 w-full items-center justify-center rounded-xl bg-white py-2 text-sm font-semibold text-foreground shadow-elevation-1 hover:shadow-elevation-2 disabled:opacity-50"
        >
          Review split
        </button>
      ) : (
        <div className="space-y-2">
          <ul className="soft-list">
            {slices.map((slice) => (
              <li key={`${slice.start}-${slice.end}`} className="soft-list-item px-3 py-2">
                <p className="text-sm font-semibold">{slice.label}</p>
                <p className="text-xs text-muted-foreground">
                  {stayInvoicePeriodDates(slice.start, slice.end)}
                </p>
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={pending}
              onClick={() => setConfirming(false)}
              className="flex-1 rounded-xl bg-white py-2 text-sm font-semibold shadow-elevation-1"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={split}
              className="flex-[2] rounded-xl bg-primary py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
            >
              {pending ? 'Splitting…' : 'Split invoices'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
