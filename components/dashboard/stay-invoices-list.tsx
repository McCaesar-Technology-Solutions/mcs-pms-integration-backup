'use client'

import { useState, useTransition } from 'react'
import { Eye, Loader2, MessageCircle, Printer } from 'lucide-react'
import { toast } from 'sonner'
import { getStaffInvoiceExport } from '@/app/actions/invoices'
import { InvoiceWhatsAppShare } from '@/components/dashboard/invoice-whatsapp-share'
import { CenteredModal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/centered-modal'
import { printInvoicePdf } from '@/lib/export/invoice-pdf'
import { formatGhs } from '@/lib/format/money'
import type { ExportHotelInfo, InvoiceExportRow } from '@/lib/export/types'
import type { StayInvoiceSummary } from '@/types'

export function stayInvoicePeriodDates(start: string | null, end: string | null) {
  if (!start || !end) return null
  const fmt = (iso: string) =>
    new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    })
  return `${fmt(start)} – ${fmt(end)}`
}

export function StayInvoicesList({
  invoices,
  onView,
}: {
  invoices: StayInvoiceSummary[]
  onView: (invoiceId: string, mode: 'view' | 'collect') => void
}) {
  const [pendingId, setPendingId] = useState<string | null>(null)
  const [share, setShare] = useState<{
    hotel: ExportHotelInfo
    invoice: InvoiceExportRow
  } | null>(null)
  const [, startTransition] = useTransition()

  if (invoices.length === 0) return null

  function runExport(
    invoiceId: string,
    action: 'print' | 'whatsapp',
  ) {
    setPendingId(invoiceId)
    startTransition(async () => {
      const result = await getStaffInvoiceExport(invoiceId)
      setPendingId(null)
      if (!result.success) {
        toast.error(result.error)
        return
      }
      if (action === 'print') {
        await printInvoicePdf(result.data.hotel, result.data.invoice)
        toast.success('Opening print dialog…')
        return
      }
      setShare(result.data)
    })
  }

  return (
    <div className="space-y-2">
      <div>
        <p className="text-xs font-medium text-muted-foreground">Stay invoices</p>
        {invoices.length > 1 && (
          <p className="mt-0.5 text-xs text-muted-foreground">
            Each row is its own bill. The original stay invoice stays printable after an extension.
          </p>
        )}
      </div>
      <ul className="soft-list">
        {invoices.map((invoice) => {
          const dates = stayInvoicePeriodDates(invoice.periodStart, invoice.periodEnd)
          const busy = pendingId === invoice.id
          return (
            <li
              key={invoice.id}
              className="soft-list-item flex flex-col gap-2 px-3 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">{invoice.label}</p>
                <p className="font-mono text-xs text-muted-foreground">
                  {invoice.invoiceNumber ?? 'Invoice'}
                  {dates ? ` · ${dates}` : ''}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {invoice.balanceDue > 0.009
                    ? `${formatGhs(invoice.balanceDue)} due`
                    : invoice.total <= 0.009
                      ? 'No charge'
                      : 'Paid'}
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    onView(invoice.id, invoice.balanceDue > 0.009 ? 'collect' : 'view')
                  }
                  className="inline-flex min-h-8 min-w-[44px] items-center justify-center gap-1 rounded-lg bg-white px-2.5 text-xs font-semibold text-foreground shadow-elevation-1 hover:shadow-elevation-2"
                >
                  <Eye className="h-3.5 w-3.5" aria-hidden />
                  View
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => runExport(invoice.id, 'print')}
                  className="inline-flex min-h-8 min-w-[44px] items-center justify-center gap-1 rounded-lg bg-white px-2.5 text-xs font-semibold text-foreground shadow-elevation-1 hover:shadow-elevation-2 disabled:opacity-50"
                >
                  {busy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                  ) : (
                    <Printer className="h-3.5 w-3.5" aria-hidden />
                  )}
                  Print
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => runExport(invoice.id, 'whatsapp')}
                  className="inline-flex min-h-8 min-w-[44px] items-center justify-center gap-1 rounded-lg bg-[#25D366]/10 px-2.5 text-xs font-semibold text-[#128C7E] hover:bg-[#25D366]/15 disabled:opacity-50"
                >
                  <MessageCircle className="h-3.5 w-3.5" aria-hidden />
                  WhatsApp
                </button>
              </div>
            </li>
          )
        })}
      </ul>

      {share && (
        <CenteredModal open onClose={() => setShare(null)} className="max-w-sm" aria-label="Send invoice">
          <ModalHeader onClose={() => setShare(null)}>
            <h3 className="text-lg font-semibold">Send via WhatsApp</h3>
            <p className="modal-panel-subtle text-sm">
              {share.invoice.invoiceNumber} — this invoice only, not the stay total.
            </p>
          </ModalHeader>
          <ModalBody>
            <InvoiceWhatsAppShare hotel={share.hotel} invoice={share.invoice} embedded />
          </ModalBody>
          <ModalFooter>
            <button
              type="button"
              onClick={() => setShare(null)}
              className="w-full rounded-xl bg-white py-2.5 text-sm font-semibold text-muted-foreground shadow-elevation-1"
            >
              Close
            </button>
          </ModalFooter>
        </CenteredModal>
      )}
    </div>
  )
}
