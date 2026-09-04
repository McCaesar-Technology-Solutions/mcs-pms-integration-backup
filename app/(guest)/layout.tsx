import { DemoModeBanner } from '@/components/demo/demo-mode-banner'
import { isDemoMode } from '@/lib/demo/enabled'

export default function GuestLayout({ children }: { children: React.ReactNode }) {
  if (isDemoMode()) {
    return (
      <>
        <DemoModeBanner />
        {children}
      </>
    )
  }
  return children
}
