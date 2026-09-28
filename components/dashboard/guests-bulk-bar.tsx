'use client'

import { toast } from 'sonner'
import { Copy, Download } from 'lucide-react'
import { BulkActionBar } from '@/components/dashboard/bulk-action-bar'
import { csvDate, csvFilename, csvMoney, downloadCsv } from '@/lib/export/download-csv'
import { copyToClipboard } from '@/lib/export/entity-refs'
import { guestRef } from '@/lib/guests/guest-ref'
import {
  guestRoomLabel,
  LOYALTY_LABEL,
  OCCUPANCY_LABEL,
  type GuestRow,
} from '@/lib/guests/guest-directory'
import { GUEST_ID_DOCUMENT_LABEL } from '@/lib/guests/id-document'

interface GuestsBulkBarProps {
  selected: GuestRow[]
  onClear: () => void
  hotelName?: string
}

export function GuestsBulkBar({ selected, onClear, hotelName = '' }: GuestsBulkBarProps) {
  if (selected.length === 0) return null

  const withPhone = selected.filter((g) => g.phone?.trim()).length

  function copyRefs() {
    void copyToClipboard(
      selected.map((g) => guestRef(g)).join(', '),
      `Copied ${selected.length} guest ref${selected.length === 1 ? '' : 's'}`,
    )
  }

  function copyPhones() {
    const phones = selected.map((g) => g.phone?.trim()).filter(Boolean) as string[]
    if (phones.length === 0) {
      toast.error('None of the selected guests have a phone number on file.')
      return
    }
    void copyToClipboard(
      phones.join(', '),
      `Copied ${phones.length} phone number${phones.length === 1 ? '' : 's'}`,
    )
  }

  function exportCsv() {
    const header = [
      'Reference',
      'Name',
      'Email',
      'Phone',
      'Room',
      'Occupancy',
      'Loyalty',
      'ID type',
      'ID number',
      'ID country',
      'Stays',
      'Total stay value (GHS)',
      'Last stay',
      'Check-in',
      'Check-out',
    ]
    const rows = selected.map((g) => [
      guestRef(g),
      g.name,
      g.email ?? '',
      g.phone ?? '',
      guestRoomLabel(g),
      OCCUPANCY_LABEL[g.occupancy],
      LOYALTY_LABEL[g.loyalty],
      g.idDocumentType ? GUEST_ID_DOCUMENT_LABEL[g.idDocumentType] : '',
      g.idDocumentNumber ?? '',
      g.idDocumentCountry ?? '',
      String(g.totalStays),
      csvMoney(g.totalSpent),
      csvDate(g.lastStay),
      csvDate(g.checkIn),
      csvDate(g.checkOut),
    ])
    downloadCsv(csvFilename(hotelName, 'guests'), [header, ...rows])
    toast.success(`Exported ${selected.length} guest${selected.length === 1 ? '' : 's'}`)
  }

  return (
    <BulkActionBar
      count={selected.length}
      onClear={onClear}
      ariaLabel="Bulk guest actions"
      actions={[
        { key: 'refs', label: 'Copy refs', icon: Copy, onClick: copyRefs },
        {
          key: 'phones',
          label: `Copy phones (${withPhone})`,
          icon: Copy,
          onClick: copyPhones,
          hidden: withPhone === 0,
        },
        { key: 'csv', label: 'Export CSV', icon: Download, onClick: exportCsv },
      ]}
    />
  )
}
