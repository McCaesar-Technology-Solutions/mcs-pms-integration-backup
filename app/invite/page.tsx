import type { Metadata } from 'next'
import { DemoInviteGate } from '@/components/demo/demo-invite-gate'

export const metadata: Metadata = {
  title: 'Invitation',
  robots: { index: false, follow: false },
}

export default async function DemoInvitePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>
}) {
  const params = await searchParams
  const error = params.error === 'expired' || params.error === 'invalid' ? params.error : null
  return <DemoInviteGate error={error} />
}
