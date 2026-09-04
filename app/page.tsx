import { redirect } from 'next/navigation'
import { DemoRolePicker } from '@/components/demo/demo-role-picker'
import { getDemoProductName, getDemoProductTagline, isDemoMode } from '@/lib/demo/enabled'
import { getDemoPersona } from '@/lib/demo/session'
import { ROLE_HOME, isStaffRole } from '@/lib/auth/roles'

export default async function Home() {
  if (isDemoMode()) {
    const persona = await getDemoPersona()
    if (persona === 'guest') {
      redirect('/guest')
    }
    if (persona && isStaffRole(persona)) {
      redirect(ROLE_HOME[persona])
    }
    return (
      <DemoRolePicker
        productName={getDemoProductName()}
        tagline={getDemoProductTagline()}
      />
    )
  }

  redirect('/login')
}
