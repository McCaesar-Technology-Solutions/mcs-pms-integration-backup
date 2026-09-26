import { DemoModeBanner } from '@/components/demo/demo-mode-banner'
import { isDemoSession } from '@/lib/demo/identity'

export default function GuestLayout({ children }: { children: React.ReactNode }) {
  if (isDemoSession()) {
    return (
      <>
        <DemoModeBanner />
        {children}
      </>
    )
  }
  return children
}
