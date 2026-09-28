import type { UserRole } from '@/types'

export const DEMO_ROLE_COOKIE = 'demo_role'
/** HttpOnly pass set when a signed invite link is redeemed. */
export const DEMO_ACCESS_COOKIE = 'demo_access'

export type DemoPersona = UserRole | 'guest'

export const DEMO_PERSONAS: {
  role: DemoPersona
  title: string
  blurb: string
  href: string
}[] = [
  {
    role: 'owner',
    title: 'Owner',
    blurb: 'Portfolio, revenue, payroll, GRA, and settings across properties.',
    href: '/owner/dashboard',
  },
  {
    role: 'manager',
    title: 'Manager',
    blurb: 'Day-to-day ops, expenses, discounts, complaints, and payroll drafts.',
    href: '/manager/dashboard',
  },
  {
    role: 'receptionist',
    title: 'Receptionist',
    blurb: 'Front desk arrivals, check-in, payments, and guest access.',
    href: '/receptionist/dashboard',
  },
  {
    role: 'technician',
    title: 'Technician',
    blurb: 'Housekeeping claims and maintenance jobs.',
    href: '/technician/tasks',
  },
  {
    role: 'guest',
    title: 'Guest',
    blurb: 'Stay portal: chat, invoices, requests, and sign-off.',
    href: '/guest',
  },
]

export function isDemoPersona(value: string | undefined | null): value is DemoPersona {
  return (
    value === 'guest' ||
    value === 'owner' ||
    value === 'manager' ||
    value === 'technician' ||
    value === 'receptionist'
  )
}

export const DEMO_HOTEL_MAIN_ID = 'demo-hotel-main'
export const DEMO_HOTEL_ANNEX_ID = 'demo-hotel-annex'
export const DEMO_GUEST_ID = 'demo-guest-001'
export const DEMO_TECH_ID = 'demo-user-technician'

/** Command-port failure. Demo writes must return this — never throw or redirect to login. */
export const DEMO_READONLY_CODE = 'demo_readonly'
export const DEMO_READONLY_MESSAGE = 'Sample data only — nothing was saved.'
