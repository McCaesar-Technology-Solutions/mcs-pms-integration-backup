'use client'

import { DESK_PAYMENT_METHODS, PAYMENT_METHOD_LABELS } from '@/lib/tax'
import type { StayPaymentHistoryRow } from '@/lib/data/stay-payment-history'
import type { PaymentMethod } from '@/types'

function money(value: number) {
  return `₵${value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function formatWhen(iso: string | null): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

interface StayPaymentHistoryListProps {
  rows: StayPaymentHistoryRow[]
  loading?: boolean
  disabled?: boolean
  onMethodChange?: (paymentRecordId: string, method: PaymentMethod) => void
}

export function StayPaymentHistoryList({
  rows,
  loading,
  disabled = false,
  onMethodChange,
}: StayPaymentHistoryListProps) {
  if (loading) {
    return (
      <p className="text-xs text-muted-foreground">Loading payment history…</p>
    )
  }

  if (rows.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">No payments recorded yet.</p>
    )
  }

  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold text-foreground">Payment history</p>
      <ul className="soft-list max-h-48 space-y-1.5 overflow-y-auto text-xs">
        {rows.map((row) => {
          const canEdit = Boolean(onMethodChange) && row.provider === 'manual'
          return (
            <li
              key={row.id}
              className="flex items-start justify-between gap-2 rounded-lg bg-white/70 px-2.5 py-2"
            >
              <div className="min-w-0">
                <p className="font-semibold text-foreground">{money(row.amount)}</p>
                {canEdit ? (
                  <div className="mt-1">
                    <label className="block">
                      <span className="sr-only">Payment method</span>
                      <select
                        value={row.paymentMethodCode ?? ''}
                        disabled={disabled}
                        onChange={(event) =>
                          onMethodChange?.(row.id, event.target.value as PaymentMethod)
                        }
                        className="w-full rounded-lg bg-white px-2 py-1 text-xs text-foreground shadow-elevation-1"
                      >
                        {row.paymentMethodCode ? null : (
                        <option value="" disabled>
                          Choose method
                        </option>
                      )}
                      {DESK_PAYMENT_METHODS.map((method) => (
                          <option key={method} value={method}>
                            {PAYMENT_METHOD_LABELS[method]}
                          </option>
                        ))}
                      </select>
                    </label>
                    {(row.metadata?.backfill || row.metadata?.type === 'deposit') && (
                      <p className="mt-1 text-muted-foreground">
                        {row.metadata?.backfill ? 'Backfill' : ''}
                        {row.metadata?.backfill && row.metadata?.type === 'deposit' ? ' · ' : ''}
                        {row.metadata?.type === 'deposit' ? 'Pre-arrival' : ''}
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="text-muted-foreground">
                    {row.paymentMethod ?? row.provider}
                    {row.metadata?.backfill ? ' · backfill' : ''}
                    {row.metadata?.type === 'deposit' ? ' · pre-arrival' : ''}
                  </p>
                )}
              </div>
              <span className="shrink-0 text-muted-foreground">{formatWhen(row.completedAt)}</span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
