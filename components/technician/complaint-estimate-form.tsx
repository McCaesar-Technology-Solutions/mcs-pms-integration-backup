'use client'

import { useEffect, useMemo, useState } from 'react'
import { Plus, Trash2, Send, Receipt } from 'lucide-react'
import { toast } from 'sonner'
import {
  fetchComplaintEstimate,
  submitComplaintEstimateWithFile,
} from '@/app/actions/complaint-estimates'
import { loadInventoryItemsForStaff } from '@/app/actions/inventory'
import { APP_FIELD_CLASS, FormField } from '@/components/ui/form-field'
import { formatGhs, MONEY_CLASS } from '@/lib/format/money'
import type { ComplaintEstimate } from '@/types'

interface MaterialRow {
  key: string
  materialName: string
  quantity: string
  unitCost: string
  inventoryItemId?: string
}

function emptyRow(): MaterialRow {
  return {
    key: crypto.randomUUID(),
    materialName: '',
    quantity: '1',
    unitCost: '',
  }
}

interface ComplaintEstimateFormProps {
  complaintId: string
  roomNumber?: string | null
  category?: string | null
  disabled?: boolean
  onSubmitted?: (estimate: ComplaintEstimate) => void
}

export function ComplaintEstimateForm({
  complaintId,
  roomNumber,
  category,
  disabled,
  onSubmitted,
}: ComplaintEstimateFormProps) {
  const [note, setNote] = useState('')
  const [labourCost, setLabourCost] = useState('')
  const [rows, setRows] = useState<MaterialRow[]>([emptyRow()])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const [hasExisting, setHasExisting] = useState(false)
  const [existingFileName, setExistingFileName] = useState<string | null>(null)
  const [invoiceFile, setInvoiceFile] = useState<File | null>(null)
  const [stockItems, setStockItems] = useState<
    { id: string; name: string; unit: string; quantityInStock: number }[]
  >([])

  useEffect(() => {
    void loadInventoryItemsForStaff()
      .then((result) => {
        if (result.success && result.data) {
          setStockItems(
            result.data.filter((i) => i.category === 'maintenance' || i.category === 'general'),
          )
        }
      })
      .catch((err) => {
        console.error('[complaints] loadInventoryItemsForStaff failed:', err)
      })
  }, [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    fetchComplaintEstimate(complaintId).then((result) => {
      if (cancelled) return
      if (result.success && result.data) {
        const est = result.data
        setHasExisting(true)
        setNote(est.note ?? '')
        setLabourCost(String(est.labour_cost))
        setSavedAt(est.updated_at ?? est.created_at)
        setExistingFileName(est.invoice_file_name ?? null)
        if (est.items && est.items.length > 0) {
          setRows(
            est.items.map((item) => ({
              key: item.id,
              materialName: item.material_name,
              quantity: String(item.quantity),
              unitCost: String(item.unit_cost),
              inventoryItemId: item.inventory_item_id ?? undefined,
            })),
          )
        } else {
          setRows([emptyRow()])
        }
      }
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [complaintId])

  const { materialsTotal, labour, grandTotal } = useMemo(() => {
    const materials = rows.reduce((sum, row) => {
      const q = parseFloat(row.quantity) || 0
      const u = parseFloat(row.unitCost) || 0
      return sum + q * u
    }, 0)
    const labourNum = parseFloat(labourCost) || 0
    return {
      materialsTotal: Math.round(materials * 100) / 100,
      labour: Math.round(labourNum * 100) / 100,
      grandTotal: Math.round((materials + labourNum) * 100) / 100,
    }
  }, [rows, labourCost])

  function updateRow(key: string, patch: Partial<MaterialRow>) {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  }

  function addRow() {
    setRows((prev) => [...prev, emptyRow()])
  }

  function removeRow(key: string) {
    setRows((prev) => (prev.length <= 1 ? prev : prev.filter((r) => r.key !== key)))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (disabled) return

    setError(null)
    setSaving(true)

    const materials = rows
      .filter((r) => r.materialName.trim())
      .map((r) => ({
        materialName: r.materialName.trim(),
        quantity: parseFloat(r.quantity) || 0,
        unitCost: parseFloat(r.unitCost) || 0,
        inventoryItemId: r.inventoryItemId,
      }))

    const formData = new FormData()
    formData.set('complaintId', complaintId)
    formData.set('note', note)
    formData.set('labourCost', String(parseFloat(labourCost) || 0))
    formData.set('materials', JSON.stringify(materials))
    if (invoiceFile) formData.set('invoiceFile', invoiceFile)

    const result = await submitComplaintEstimateWithFile(formData)

    setSaving(false)

    if (!result.success) {
      setError(result.error)
      return
    }

    setHasExisting(true)
    setSavedAt(new Date().toISOString())
    if (invoiceFile) {
      setExistingFileName(invoiceFile.name)
      setInvoiceFile(null)
    }
    toast.success('Invoice sent to manager.')
    if (result.data) onSubmitted?.(result.data)
  }

  if (loading) {
    return (
      <div className="rounded-xl bg-white px-3 py-4 text-center text-sm text-muted-foreground shadow-elevation-1">
        Loading estimate…
      </div>
    )
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4 rounded-xl bg-white p-4 shadow-elevation-1">
      <div className="flex items-center gap-2">
        <Receipt className="h-4 w-4 text-[var(--brand-action)]" />
        <h3 className="text-sm font-semibold text-[var(--brand-action)]">Send invoice to manager</h3>
      </div>
      {(roomNumber || category) && (
        <p className="text-xs font-semibold text-[var(--brand-action)]">
          {[roomNumber ? `Room ${roomNumber}` : null, category ? category.replace(/_/g, ' ') : null]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}
      <p className="text-xs leading-relaxed text-muted-foreground">
        Optional — upload a PDF or photo, and/or enter materials and labour below. Send anytime
        before or after work.
      </p>

      <div>
        <FormField label="Upload invoice file">
        <input
          type="file"
          accept=".pdf,image/jpeg,image/png,image/webp"
          disabled={disabled || saving}
          onChange={(e) => setInvoiceFile(e.target.files?.[0] ?? null)}
          className="block w-full text-sm text-muted-foreground file:mr-3 file:rounded-lg file:border-0 file:bg-primary/10 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-primary"
        />
        </FormField>
        {existingFileName && !invoiceFile && (
          <p className="mt-1.5 text-xs text-muted-foreground">
            Current file: <span className="font-medium text-foreground">{existingFileName}</span>
            {' — choose a new file to replace it.'}
          </p>
        )}
        {invoiceFile && (
          <p className="mt-1.5 text-xs text-emerald-700">Ready to upload: {invoiceFile.name}</p>
        )}
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-muted-foreground">
            Line items (optional)
          </span>
          <button
            type="button"
            onClick={addRow}
            disabled={disabled || saving}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-action)] disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            Add material row
          </button>
        </div>

        <div className="overflow-x-auto rounded-lg border border-[#E9ECEF]">
          <table className="w-full min-w-[320px] text-left text-xs">
            <thead className="bg-secondary/60 text-xs font-medium text-muted-foreground">
              <tr>
                <th className="px-2 py-2">Material</th>
                <th className="w-16 px-2 py-2">Qty</th>
                <th className="w-20 px-2 py-2">Unit ₵</th>
                <th className="w-16 px-2 py-2 text-right">Line</th>
                <th className="w-8" />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const line =
                  Math.round(
                    (parseFloat(row.quantity) || 0) * (parseFloat(row.unitCost) || 0) * 100,
                  ) / 100
                return (
                  <tr key={row.key} className="border-t border-[#E9ECEF]">
                    <td className="px-2 py-1.5">
                      {stockItems.length > 0 && (
                        <select
                          value={row.inventoryItemId ?? ''}
                          onChange={(e) => {
                            const id = e.target.value || undefined
                            const item = stockItems.find((s) => s.id === id)
                            updateRow(row.key, {
                              inventoryItemId: id,
                              materialName: item?.name ?? row.materialName,
                            })
                          }}
                          disabled={disabled || saving}
                          className="mb-1 w-full rounded-md border-0 bg-[#F7F4FB] px-2 py-1 text-xs outline-none"
                        >
                          <option value="">Link stock item (optional)</option>
                          {stockItems.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.name} ({item.quantityInStock} {item.unit})
                            </option>
                          ))}
                        </select>
                      )}
                      <input
                        type="text"
                        value={row.materialName}
                        onChange={(e) => updateRow(row.key, { materialName: e.target.value })}
                        placeholder="e.g. PVC pipe"
                        disabled={disabled || saving}
                        className="w-full rounded-md border-0 bg-[#F7F4FB] px-2 py-1.5 text-sm outline-none focus:ring-2 focus:ring-[var(--brand-action)]/15"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="number"
                        min="0.01"
                        step="any"
                        value={row.quantity}
                        onChange={(e) => updateRow(row.key, { quantity: e.target.value })}
                        disabled={disabled || saving}
                        className="w-full rounded-md border-0 bg-[#F7F4FB] px-2 py-1.5 text-sm outline-none focus:ring-2 focus:ring-[var(--brand-action)]/15"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={row.unitCost}
                        onChange={(e) => updateRow(row.key, { unitCost: e.target.value })}
                        placeholder="0"
                        disabled={disabled || saving}
                        className="w-full rounded-md border-0 bg-[#F7F4FB] px-2 py-1.5 text-sm outline-none focus:ring-2 focus:ring-[var(--brand-action)]/15"
                      />
                    </td>
                    <td className={`px-2 py-1.5 text-right font-semibold text-foreground ${MONEY_CLASS}`}>
                      {formatGhs(line)}
                    </td>
                    <td className="px-1 py-1.5">
                      <button
                        type="button"
                        onClick={() => removeRow(row.key)}
                        disabled={disabled || saving || rows.length <= 1}
                        className="rounded p-1 text-muted-foreground hover:text-red-600 disabled:opacity-30"
                        aria-label="Remove row"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      <FormField label="Labour cost (₵)">
        <input
          type="number"
          min="0"
          step="0.01"
          value={labourCost}
          onChange={(e) => setLabourCost(e.target.value)}
          placeholder="0.00"
          disabled={disabled || saving}
          className={APP_FIELD_CLASS}
        />
      </FormField>

      <FormField label="Note to manager">
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Scope of work, timeline, assumptions…"
          rows={3}
          disabled={disabled || saving}
          className={`${APP_FIELD_CLASS} min-h-24 resize-none`}
        />
      </FormField>

      <div className="surface-inset rounded-xl px-3 py-3 text-sm">
        <div className="flex justify-between text-muted-foreground">
          <span>Materials</span>
          <span className={MONEY_CLASS}>{formatGhs(materialsTotal)}</span>
        </div>
        <div className="mt-1 flex justify-between text-muted-foreground">
          <span>Labour</span>
          <span className={MONEY_CLASS}>{formatGhs(labour)}</span>
        </div>
        <div className="mt-2 flex justify-between border-t border-border pt-2 font-bold text-primary">
          <span>Invoice total</span>
          <span className={MONEY_CLASS}>{formatGhs(grandTotal)}</span>
        </div>
      </div>

      {error && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
      )}

      {hasExisting && savedAt && !error && (
        <p className="text-center text-xs text-emerald-700">
          Invoice sent · manager notified · {new Date(savedAt).toLocaleString()}
        </p>
      )}

      <button
        type="submit"
        disabled={disabled || saving}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--brand-action)] py-3 text-sm font-semibold text-white shadow-elevation-1 transition-all hover:shadow-elevation-2 disabled:opacity-60"
      >
        <Send className="h-4 w-4" />
        {saving
          ? 'Submitting…'
          : hasExisting
            ? 'Update & resubmit invoice'
            : 'Send invoice to manager'}
      </button>
    </form>
  )
}
