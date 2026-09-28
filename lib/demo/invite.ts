import { DEMO_ACCESS_COOKIE } from '@/lib/demo/constants'
import { mintDemoInvite, verifyDemoInvite } from '@/lib/demo/invite-core.mjs'

export type DemoInviteVerdict =
  | { ok: true; maxAge: number }
  | { ok: false; reason: 'invalid' | 'expired' }

function asVerdict(value: { ok?: boolean; reason?: string; maxAge?: number }): DemoInviteVerdict {
  if (value.ok && typeof value.maxAge === 'number') return { ok: true, maxAge: value.maxAge }
  return { ok: false, reason: value.reason === 'expired' ? 'expired' : 'invalid' }
}

export { DEMO_ACCESS_COOKIE }

const MIN_SECRET_LENGTH = 16

export function demoInviteSecret(): string {
  const secret = process.env.DEMO_INVITE_SECRET?.trim() ?? ''
  return secret.length >= MIN_SECRET_LENGTH ? secret : ''
}

export function demoAccessCookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge,
  }
}

export async function readDemoAccess(token: string | undefined | null): Promise<DemoInviteVerdict> {
  return asVerdict(await verifyDemoInvite(token ?? '', demoInviteSecret()))
}

export async function createDemoInvite(days: number) {
  return mintDemoInvite(demoInviteSecret(), days)
}

export function demoInviteEntryUrl(token: string, origin?: string) {
  const base = (origin || process.env.NEXT_PUBLIC_APP_URL || 'https://roomstral-demo.vercel.app').replace(
    /\/$/,
    '',
  )
  const url = new URL('/invite', base)
  url.searchParams.set('t', token)
  return url.toString()
}
