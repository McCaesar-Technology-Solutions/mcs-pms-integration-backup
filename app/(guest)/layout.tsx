import { DemoModeBanner } from '@/components/demo/demo-mode-banner'
import { isDemoSession } from '@/lib/demo/identity'

export default function GuestLayout({ children }: { children: React.ReactNode }) {
  if (isDemoSession()) {
    return (
      <>
        <div className="flex justify-end px-4 pt-3">
          <DemoModeBanner />
        </div>
        {children}
      </>
    )
  }
  return children
}
