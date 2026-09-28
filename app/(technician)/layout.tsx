import { redirect } from 'next/navigation'
import { getVerifiedProfile } from '@/lib/auth/get-profile'
import { loginPath, staffShellSession } from '@/lib/auth/paths'
import { getStaffContacts } from '@/lib/data/contacts'
import { tryCreateAdminClient } from '@/lib/supabase/admin'
import { propertyImagePublicUrl } from '@/lib/properties/image-storage'
import { TechnicianShell } from '@/components/technician/technician-shell'
import { DEMO_HOTELS } from '@/lib/demo/profiles'
import { getDemoProductName } from '@/lib/demo/enabled'

export default async function TechnicianLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const shell = staffShellSession()
  const profile = await getVerifiedProfile()
  if (!profile || profile.role !== 'technician') {
    redirect(loginPath())
  }

  let managerContacts: Awaited<ReturnType<typeof getStaffContacts>> = []
  let propertyName = shell.demoMode
    ? DEMO_HOTELS[0]?.name ?? getDemoProductName()
    : 'MOJO Apartments'
  let propertyImageUrl: string | null = null

  if (!shell.demoMode && profile.hotel_id) {
    try {
      const admin = tryCreateAdminClient()
      const [contacts, hotelResult] = await Promise.all([
        getStaffContacts(profile.hotel_id, ['manager']),
        admin
          ? admin.from('hotels').select('name, profile_image_path').eq('id', profile.hotel_id).maybeSingle()
          : Promise.resolve({ data: null }),
      ])
      managerContacts = contacts
      propertyName = hotelResult.data?.name ?? propertyName
      propertyImageUrl = propertyImagePublicUrl(hotelResult.data?.profile_image_path)
    } catch (err) {
      console.error('[technician layout] property load failed:', err)
    }
  }

  return (
    <TechnicianShell
      profile={profile}
      managerContacts={managerContacts}
      propertyName={propertyName}
      propertyImageUrl={propertyImageUrl}
      demoMode={shell.demoMode}
    >
      {children}
    </TechnicianShell>
  )
}
