import { Suspense } from 'react'
import { redirect } from 'next/navigation'
import { InventoryManager } from '@/components/dashboard/inventory-manager'
import { PageHeader } from '@/components/dashboard/page-header'
import { getProfile } from '@/lib/auth/get-profile'
import { loadInventoryPageData } from '@/lib/data/inventory'
import { loginPath } from '@/lib/auth/paths'

export const dynamic = 'force-dynamic'

function InventoryLoadingFallback() {
  return (
    <div className="surface-card p-8 text-center text-sm text-muted-foreground">
      Loading inventory…
    </div>
  )
}

export default async function ManagerInventoryPage() {
  let profile
  try {
    profile = await getProfile()
  } catch (err) {
    console.error('[manager/inventory] getProfile failed:', err)
    redirect(loginPath())
  }

  if (!profile?.hotel_id) redirect(loginPath())

  const { items, movements, movementsThisWeek } = await loadInventoryPageData(profile.hotel_id)

  return (
    <div className="page-shell page-content-stack">
      <PageHeader
        badge="Operations"
        title="Inventory"
        description="Update stock, receive deliveries, and monitor low-inventory alerts."
      />
      <Suspense fallback={<InventoryLoadingFallback />}>
        <InventoryManager
          items={items}
          movements={movements}
          movementsThisWeek={movementsThisWeek}
          staffRole="manager"
          canRecordExpense
        />
      </Suspense>
    </div>
  )
}
