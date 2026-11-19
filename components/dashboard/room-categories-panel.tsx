'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import {
  createRoomCategory,
  deleteRoomCategory,
  updateRoomCategory,
} from '@/app/actions/room-categories'
import {
  CenteredModal,
  ModalBody,
  ModalFooter,
  ModalHeader,
} from '@/components/ui/centered-modal'
import { APP_FIELD_CLASS, FormField } from '@/components/ui/form-field'
import type { RoomCategory } from '@/types'

interface RoomCategoriesPanelProps {
  categories: RoomCategory[]
}

export function RoomCategoriesPanel({ categories }: RoomCategoriesPanelProps) {
  const router = useRouter()
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<RoomCategory | null>(null)

  return (
    <div className="surface-card p-6">
      <div className="surface-card-accent" />
      <div className="relative mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-foreground">Room categories</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Define categories and default nightly, weekly, or monthly rates for your rooms.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreating(true)}
          className="app-btn app-btn-primary inline-flex items-center gap-2"
        >
          <Plus className="h-4 w-4" />
          Add category
        </button>
      </div>

      {categories.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          No categories yet. Add one before creating rooms.
        </p>
      ) : (
        <div className="relative flex flex-col gap-2">
          {categories.map((category) => (
            <div
              key={category.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white px-4 py-3.5 shadow-[0_0_0_1px_rgba(var(--glow-purple),0.05),0_1px_2px_rgba(var(--shadow-tint),0.04)] transition-shadow hover:shadow-[0_0_0_1px_rgba(var(--glow-purple),0.1),0_4px_12px_rgba(var(--glow-purple),0.08)]"
            >
              <div>
                <p className="font-semibold text-foreground">{category.name}</p>
                <p className="text-sm text-muted-foreground">
                  Nightly: ₵{category.default_nightly_rate.toLocaleString()}
                  {category.default_weekly_rate != null
                    ? ` · Weekly: ₵${category.default_weekly_rate.toLocaleString()}`
                    : ''}
                  {category.default_monthly_rate != null
                    ? ` · Monthly: ₵${category.default_monthly_rate.toLocaleString()}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditing(category)}
                className="app-btn app-btn-secondary app-btn-sm"
              >
                <Pencil className="h-3.5 w-3.5" />
                Edit
              </button>
            </div>
          ))}
        </div>
      )}

      {creating && (
        <CategoryModal
          onClose={() => setCreating(false)}
          onDone={() => {
            setCreating(false)
            router.refresh()
          }}
        />
      )}

      {editing && (
        <CategoryModal
          category={editing}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null)
            router.refresh()
          }}
        />
      )}
    </div>
  )
}

interface CategoryModalProps {
  category?: RoomCategory
  onClose: () => void
  onDone: () => void
}

function CategoryModal({ category, onClose, onDone }: CategoryModalProps) {
  const isEdit = Boolean(category)
  const [name, setName] = useState(category?.name ?? '')
  const [rate, setRate] = useState(String(category?.default_nightly_rate ?? ''))
  const [weeklyRate, setWeeklyRate] = useState(
    category?.default_weekly_rate != null ? String(category.default_weekly_rate) : '',
  )
  const [monthlyRate, setMonthlyRate] = useState(
    category?.default_monthly_rate != null ? String(category.default_monthly_rate) : '',
  )
  const [annualRate, setAnnualRate] = useState(
    category?.default_annual_rate != null ? String(category.default_annual_rate) : '',
  )
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function save() {
    setError(null)
    startTransition(async () => {
      const defaultNightlyRate = Number(rate)
      const defaultWeeklyRate: number | '' =
        weeklyRate.trim() === '' ? '' : Number(weeklyRate)
      const defaultMonthlyRate: number | '' =
        monthlyRate.trim() === '' ? '' : Number(monthlyRate)
      const defaultAnnualRate: number | '' =
        annualRate.trim() === '' ? '' : Number(annualRate)
      const result = isEdit
        ? await updateRoomCategory(category!.id, {
            name,
            defaultNightlyRate,
            defaultWeeklyRate,
            defaultMonthlyRate,
            defaultAnnualRate,
          })
        : await createRoomCategory({
            name,
            defaultNightlyRate,
            defaultWeeklyRate,
            defaultMonthlyRate,
            defaultAnnualRate,
          })
      if (result.success) {
        onDone()
      } else {
        setError(result.error)
      }
    })
  }

  function remove() {
    setError(null)
    startTransition(async () => {
      const result = await deleteRoomCategory(category!.id)
      if (result.success) {
        onDone()
      } else {
        setError(result.error)
      }
    })
  }

  return (
    <CenteredModal open onClose={onClose} aria-label={isEdit ? 'Edit category' : 'Add category'}>
      <ModalHeader onClose={onClose}>
        <h3 className="text-lg font-semibold text-foreground">
          {isEdit ? 'Edit category' : 'Add category'}
        </h3>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {isEdit
            ? 'Update the name or default rates.'
            : 'New rooms can pick this category when created.'}
        </p>
      </ModalHeader>

      <ModalBody className="space-y-4">
        <FormField label="Category name">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Executive Suite"
            className={APP_FIELD_CLASS}
          />
        </FormField>

        <FormField label="Default nightly rate (₵)">
          <input
            type="number"
            min={0}
            step="0.01"
            value={rate}
            onChange={(e) => setRate(e.target.value)}
            placeholder="250"
            className={APP_FIELD_CLASS}
          />
        </FormField>

        <FormField label="Default weekly rate (₵, optional)">
          <input
            type="number"
            min={0}
            step="0.01"
            value={weeklyRate}
            onChange={(e) => setWeeklyRate(e.target.value)}
            placeholder="1500"
            className={APP_FIELD_CLASS}
          />
        </FormField>

        <FormField label="Default monthly rate (₵, optional)">
          <input
            type="number"
            min={0}
            step="0.01"
            value={monthlyRate}
            onChange={(e) => setMonthlyRate(e.target.value)}
            placeholder="6000"
            className={APP_FIELD_CLASS}
          />
        </FormField>

        <FormField label="Default annual rate (₵, optional)">
          <input
            type="number"
            min={0}
            step="0.01"
            value={annualRate}
            onChange={(e) => setAnnualRate(e.target.value)}
            placeholder="72000"
            className={APP_FIELD_CLASS}
          />
        </FormField>

        {error && (
          <p className="rounded-xl bg-red-50 px-3 py-2.5 text-sm text-red-700">{error}</p>
        )}
      </ModalBody>

      <ModalFooter className="flex items-center justify-between gap-3">
        {isEdit ? (
          <button
            type="button"
            onClick={remove}
            disabled={pending}
            className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2.5 text-sm font-semibold text-red-600 transition-colors hover:bg-red-50 disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4" />
            Delete
          </button>
        ) : (
          <span />
        )}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            className="app-btn app-btn-ghost"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={save}
            disabled={pending}
            className="app-btn app-btn-primary"
          >
            {pending ? 'Saving…' : isEdit ? 'Save changes' : 'Add category'}
          </button>
        </div>
      </ModalFooter>
    </CenteredModal>
  )
}
