import { Suspense } from 'react'
import { redirect } from 'next/navigation'
import { StaffMessagesHub } from '@/components/guest-messages/staff-messages-hub'
import { getProfile } from '@/lib/auth/get-profile'
import { loadGuestConversations } from '@/lib/data/guest-conversations'
import { loadStaffConversations } from '@/lib/data/staff-conversations'
import { getStaffData } from '@/lib/data/staff'
import { loginPath } from '@/lib/auth/paths'

export default async function ManagerMessagesPage() {
  const profile = await getProfile()
  if (!profile?.hotel_id) redirect(loginPath())

  const [conversations, staffConversations, { staff }] = await Promise.all([
    loadGuestConversations(profile.hotel_id),
    loadStaffConversations(profile.hotel_id, profile.id, profile.role),
    getStaffData(),
  ])

  const hotelStaff = staff.map((s) => ({ id: s.id, name: s.name, role: s.role }))

  return (
    <div className="page-shell page-shell--messages">
      <Suspense fallback={null}>
        <StaffMessagesHub
          guestConversations={conversations}
          staffConversations={staffConversations}
          hotelStaff={hotelStaff}
          currentUserId={profile.id}
          basePath="/manager/messages"
          reservationsHref="/manager/reservations"
          canManageGroupMembers
        />
      </Suspense>
    </div>
  )
}
