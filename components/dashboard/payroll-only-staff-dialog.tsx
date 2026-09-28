'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { upsertPayrollOnlyEmployee } from '@/app/actions/payroll'
import { FormField, APP_FIELD_CLASS } from '@/components/ui/form-field'
import {
  CenteredModal,
  ModalBody,
  ModalFooter,
  ModalHeader,
} from '@/components/ui/centered-modal'
import type { EmployeeCompensationRow, PayType } from '@/lib/payroll/types'
import { PAY_TYPE_AMOUNT_HINT, PAY_TYPE_LABELS } from '@/lib/payroll/types'

interface PayrollOnlyStaffDialogProps {
  open: boolean
  onClose: () => void
  initial?: EmployeeCompensationRow | null
}

export function PayrollOnlyStaffDialog({ open, onClose, initial }: PayrollOnlyStaffDialogProps) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [name, setName] = useState(initial?.staffName ?? '')
  const [role, setRole] = useState(initial?.jobTitle ?? initial?.staffRole ?? '')
  const [phone, setPhone] = useState(initial?.phone ?? '')
  const [payType, setPayType] = useState<PayType>(initial?.payType ?? 'salary')
  const [baseAmount, setBaseAmount] = useState(String(initial?.baseAmount ?? 0))
  const [momoNumber, setMomoNumber] = useState(initial?.momoNumber ?? '')
  const [bankName, setBankName] = useState(initial?.bankName ?? '')
  const [bankAccount, setBankAccount] = useState(initial?.bankAccount ?? '')
  const [tin, setTin] = useState(initial?.tin ?? '')
  const [ssnitNumber, setSsnitNumber] = useState(initial?.ssnitNumber ?? '')
  const [hireDate, setHireDate] = useState(initial?.hireDate ?? '')
  const [payrollActive, setPayrollActive] = useState(initial?.payrollActive ?? true)
  const [notes, setNotes] = useState(initial?.notes ?? '')

  function handleSave() {
    const amount = Number(baseAmount)
    if (!name.trim() || !role.trim() || !phone.trim()) {
      toast.error('Name, role, and phone are required.')
      return
    }
    if (Number.isNaN(amount) || amount < 0) {
      toast.error('Enter a valid base amount.')
      return
    }

    startTransition(async () => {
      const result = await upsertPayrollOnlyEmployee({
        id: initial?.id,
        name,
        role,
        phone,
        payType,
        baseAmount: amount,
        momoNumber: momoNumber || null,
        bankName: bankName || null,
        bankAccount: bankAccount || null,
        tin: tin || null,
        ssnitNumber: ssnitNumber || null,
        hireDate: hireDate || null,
        payrollActive,
        notes: notes || null,
      })
      if (!result.success) {
        toast.error(result.error)
        return
      }
      toast.success(initial ? `Updated ${name.trim()}` : `Added ${name.trim()} to payroll`)
      onClose()
      router.refresh()
    })
  }

  return (
    <CenteredModal
      open={open}
      onClose={onClose}
      className="max-w-lg"
      aria-label={initial ? 'Edit payroll staff' : 'Add payroll staff'}
    >
      <ModalHeader onClose={onClose}>
        <h3 className="text-lg font-semibold text-foreground">
          {initial ? `Payroll staff · ${initial.staffName}` : 'Add payroll staff'}
        </h3>
        <p className="mt-1 text-xs text-muted-foreground">
          They are paid here only. This does not create a login or send an invite.
        </p>
      </ModalHeader>
      <ModalBody className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Name">
            <input
              className={APP_FIELD_CLASS}
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
            />
          </FormField>
          <FormField label="Role" hint="Job title, such as cook, security, or cleaner.">
            <input
              className={APP_FIELD_CLASS}
              value={role}
              onChange={(e) => setRole(e.target.value)}
            />
          </FormField>
          <FormField label="Phone">
            <input
              className={APP_FIELD_CLASS}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+233…"
              inputMode="tel"
              autoComplete="tel"
            />
          </FormField>
          <FormField label="Pay type">
            <select
              className={APP_FIELD_CLASS}
              value={payType}
              onChange={(e) => setPayType(e.target.value as PayType)}
            >
              <option value="salary">{PAY_TYPE_LABELS.salary}</option>
              <option value="daily">{PAY_TYPE_LABELS.daily}</option>
              <option value="hourly">{PAY_TYPE_LABELS.hourly}</option>
            </select>
          </FormField>
          <FormField label="Base amount (GHS)" hint={PAY_TYPE_AMOUNT_HINT}>
            <input
              type="number"
              min={0}
              step="0.01"
              className={APP_FIELD_CLASS}
              value={baseAmount}
              onChange={(e) => setBaseAmount(e.target.value)}
            />
          </FormField>
          <FormField label="Hire date">
            <input
              type="date"
              className={APP_FIELD_CLASS}
              value={hireDate}
              onChange={(e) => setHireDate(e.target.value)}
            />
          </FormField>
          <FormField label="MoMo number">
            <input
              className={APP_FIELD_CLASS}
              value={momoNumber}
              onChange={(e) => setMomoNumber(e.target.value)}
              placeholder="+233…"
            />
          </FormField>
          <FormField label="Bank name">
            <input
              className={APP_FIELD_CLASS}
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
            />
          </FormField>
          <FormField label="Bank account">
            <input
              className={APP_FIELD_CLASS}
              value={bankAccount}
              onChange={(e) => setBankAccount(e.target.value)}
            />
          </FormField>
          <FormField label="TIN">
            <input className={APP_FIELD_CLASS} value={tin} onChange={(e) => setTin(e.target.value)} />
          </FormField>
          <FormField
            label="SSNIT number"
            hint="Staff ID only. Payroll still deducts 5.5% of basic, then PAYE."
          >
            <input
              className={APP_FIELD_CLASS}
              value={ssnitNumber}
              onChange={(e) => setSsnitNumber(e.target.value)}
            />
          </FormField>
        </div>
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input
            type="checkbox"
            checked={payrollActive}
            onChange={(e) => setPayrollActive(e.target.checked)}
            className="rounded border-border"
          />
          Include in payroll runs
        </label>
        <FormField label="Notes">
          <textarea
            className={APP_FIELD_CLASS}
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </FormField>
      </ModalBody>
      <ModalFooter>
        <button type="button" onClick={onClose} className="app-btn app-btn-secondary">
          Cancel
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={handleSave}
          className="app-btn app-btn-primary disabled:opacity-50"
        >
          {pending ? 'Saving…' : initial ? 'Save' : 'Add to payroll'}
        </button>
      </ModalFooter>
    </CenteredModal>
  )
}
