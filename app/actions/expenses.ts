'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { loadVerifiedStaffProfile } from '@/lib/auth/staff-session'
import { isDemoMode } from '@/lib/demo/enabled'
import { createAdminClient } from '@/lib/supabase/admin'

export type ExpenseActionResult<T = void> =
  | { success: true; data?: T }
  | { success: false; error: string }

const expenseSchema = z.object({
  category: z.string().min(1).max(60),
  description: z.string().min(1).max(200),
  amount: z.number().min(0),
  expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  vendor: z.string().max(120).optional(),
  paymentStatus: z.enum(['pending', 'paid']),
})

const deleteExpenseSchema = z.object({
  id: z.string().uuid(),
})

async function requireExpenseStaff() {
  return loadVerifiedStaffProfile({ roles: ['owner', 'manager'] })
}

function revalidateExpenses() {
  revalidatePath('/owner/expenses')
  revalidatePath('/manager/expenses')
  revalidatePath('/owner/dashboard')
  revalidatePath('/manager/dashboard')
}

export async function createExpense(input: z.infer<typeof expenseSchema>): Promise<ExpenseActionResult> {
  if (isDemoMode()) {
    return { success: false, error: 'Demo mode — sample data only.' }
  }

  const parsed = expenseSchema.safeParse(input)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid expense.' }
  }

  const profile = await requireExpenseStaff()
  if (!profile?.hotel_id) {
    return { success: false, error: 'Only owners and managers can record expenses.' }
  }

  const admin = createAdminClient()
  const { error } = await admin.from('expenses').insert({
    hotel_id: profile.hotel_id,
    category: parsed.data.category.trim(),
    description: parsed.data.description.trim(),
    amount: parsed.data.amount,
    expense_date: parsed.data.expenseDate,
    vendor: parsed.data.vendor?.trim() || null,
    payment_status: parsed.data.paymentStatus,
    created_by: profile.id,
  })

  if (error) return { success: false, error: error.message }
  revalidateExpenses()
  return { success: true }
}

export async function deleteExpense(id: string): Promise<ExpenseActionResult> {
  if (isDemoMode()) {
    return { success: false, error: 'Demo mode — sample data only.' }
  }

  const parsed = deleteExpenseSchema.safeParse({ id })
  if (!parsed.success) {
    return { success: false, error: 'Invalid expense.' }
  }

  const profile = await requireExpenseStaff()
  if (!profile?.hotel_id) {
    return { success: false, error: 'Only owners and managers can delete expenses.' }
  }

  const admin = createAdminClient()
  const { error } = await admin
    .from('expenses')
    .delete()
    .eq('id', parsed.data.id)
    .eq('hotel_id', profile.hotel_id)
  if (error) return { success: false, error: error.message }
  revalidateExpenses()
  return { success: true }
}
