import { redirect } from 'next/navigation'
import { getVerifiedProfile } from '@/lib/auth/get-profile'
import { loadOwnPayslips } from '@/lib/data/payroll'
import { MyPayslipsPanel } from '@/components/dashboard/my-payslips-panel'
import { loginPath } from '@/lib/auth/paths'

export default async function ReceptionistPayslipsPage() {
  const profile = await getVerifiedProfile()
  if (!profile || profile.role !== 'receptionist' || !profile.hotel_id) {
    redirect(loginPath())
  }

  const data = await loadOwnPayslips(profile.id, profile.hotel_id)

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <div>
        <h1 className="text-xl font-semibold text-foreground">My payslips</h1>
        <p className="text-sm text-muted-foreground">
          Download your paid payslips for {data?.hotelName ?? 'your property'}.
        </p>
      </div>
      <MyPayslipsPanel hotelName={data?.hotelName ?? 'Property'} slips={data?.slips ?? []} />
    </div>
  )
}
