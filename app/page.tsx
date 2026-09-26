import { redirect } from 'next/navigation'
import { DemoRolePicker } from '@/components/demo/demo-role-picker'
import { getDemoProductName, getDemoProductTagline } from '@/lib/demo/enabled'
import { isDemoSession } from '@/lib/demo/identity'
import { loginPath } from '@/lib/auth/paths'

export default async function Home() {
  if (isDemoSession()) {
    return (
      <DemoRolePicker
        productName={getDemoProductName()}
        tagline={getDemoProductTagline()}
      />
    )
  }

  redirect(loginPath())
}
