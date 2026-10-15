'use client'

import {
  computeInvoiceTaxesWithOption,
  defaultHotelTaxRates,
  type HotelTaxRates,
  type VatMode,
} from '@/lib/tax'

function money(value: number) {
  return `₵${value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export function TaxPreviewLines({
  amount,
  includeTax,
  vatMode,
  taxRates,
  splitBills = false,
}: {
  amount: number
  includeTax: boolean
  vatMode: VatMode
  taxRates?: HotelTaxRates
  /** More than one bill already exists for the stay. */
  splitBills?: boolean
}) {
  if (!includeTax || amount <= 0) return null

  const taxes = computeInvoiceTaxesWithOption(
    amount,
    vatMode,
    true,
    taxRates ?? defaultHotelTaxRates(),
  )
  const lines: Array<[string, number]> = [
    ['NHIL', taxes.nhil],
    ['GETFund', taxes.getfund],
    ['COVID levy', taxes.covid],
    ['VAT', taxes.vat],
    ['E-levy', taxes.elevy],
    ['Tourism levy', taxes.tourism],
  ]

  return (
    <div className="space-y-1 rounded-lg bg-white/70 px-3 py-2 text-xs">
      <p className="font-medium text-foreground">Preview of the checkout invoice</p>
      {splitBills ? (
        <p className="text-muted-foreground">
          Split bills are taxed per period on the invoice.
        </p>
      ) : null}
      {lines
        .filter(([, value]) => value > 0.009)
        .map(([label, value]) => (
          <div key={label} className="flex justify-between gap-2 text-muted-foreground">
            <span>{label}</span>
            <span className="font-medium text-foreground">{money(value)}</span>
          </div>
        ))}
      <div className="flex justify-between gap-2 pt-1 font-semibold text-foreground">
        <span>Total with tax</span>
        <span>{money(taxes.total)}</span>
      </div>
    </div>
  )
}
