import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  DEMO_READONLY_CODE,
  DEMO_READONLY_MESSAGE,
  isDemoPersona,
} from '@/lib/demo/constants'
import { isDemoMode, shouldUseStubBrowserClient, validateDemoEnv } from '@/lib/demo/enabled'
import { DEMO_LIVE, demoRead, isDemoHit } from '@/lib/demo/read'
import { demoPickerMustReset } from '@/lib/demo/session'
import { DEMO_HOTEL_MAIN_ID } from '@/lib/demo/constants'
import { demoPropertySnapshot } from '@/lib/demo/browser-property'
import { createDemoStubClient } from '@/lib/demo/stub-client'
import { createClient } from '@/lib/supabase/client'

const DEMO_ENV_KEYS = [
  'DEMO_MODE',
  'NEXT_PUBLIC_DEMO_MODE',
  'NEXT_PUBLIC_APP_URL',
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
] as const

function snapshotDemoEnv() {
  return Object.fromEntries(DEMO_ENV_KEYS.map((key) => [key, process.env[key]]))
}

function restoreDemoEnv(snapshot: Record<string, string | undefined>) {
  for (const key of DEMO_ENV_KEYS) {
    const value = snapshot[key]
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
}

describe('demo personas', () => {
  it('accepts staff and guest roles', () => {
    expect(isDemoPersona('owner')).toBe(true)
    expect(isDemoPersona('guest')).toBe(true)
    expect(isDemoPersona('admin')).toBe(false)
    expect(isDemoPersona(null)).toBe(false)
  })
})

describe('demo command port contract', () => {
  it('locks the fail-closed copy used by actions', () => {
    expect(DEMO_READONLY_CODE).toBe('demo_readonly')
    expect(DEMO_READONLY_MESSAGE).toBe('Sample data only — nothing was saved.')
  })
})

describe('isDemoMode', () => {
  let snap: Record<string, string | undefined>

  beforeEach(() => {
    snap = snapshotDemoEnv()
  })

  afterEach(() => {
    restoreDemoEnv(snap)
  })

  it('is off when both flags are unset', () => {
    delete process.env.DEMO_MODE
    delete process.env.NEXT_PUBLIC_DEMO_MODE
    expect(isDemoMode()).toBe(false)
  })

  it('is on when DEMO_MODE=true', () => {
    process.env.DEMO_MODE = 'true'
    delete process.env.NEXT_PUBLIC_DEMO_MODE
    expect(isDemoMode()).toBe(true)
  })
})

describe('demoRead port', () => {
  let snap: Record<string, string | undefined>

  beforeEach(() => {
    snap = snapshotDemoEnv()
  })

  afterEach(() => {
    restoreDemoEnv(snap)
  })

  it('is a live miss when demo is off', () => {
    delete process.env.DEMO_MODE
    delete process.env.NEXT_PUBLIC_DEMO_MODE
    const value = demoRead(() => 'fixture')
    expect(value).toBe(DEMO_LIVE)
    expect(isDemoHit(value)).toBe(false)
  })

  it('returns factory results including null', () => {
    process.env.DEMO_MODE = 'true'
    const hit = demoRead(() => 'fixture')
    expect(isDemoHit(hit)).toBe(true)
    if (isDemoHit(hit)) expect(hit).toBe('fixture')

    const empty = demoRead(() => null)
    expect(isDemoHit(empty)).toBe(true)
    if (isDemoHit(empty)) expect(empty).toBeNull()
  })
})

describe('demo picker entry', () => {
  const q = (raw: string) => new URLSearchParams(raw)

  it('clears leftover persona and marketing fresh flags on /', () => {
    expect(demoPickerMustReset('/', q(''), true)).toBe(true)
    expect(demoPickerMustReset('/', q('fresh=1'), false)).toBe(true)
    expect(demoPickerMustReset('/', q('switch=1'), false)).toBe(true)
  })

  it('does not reset a clean picker or a staff path', () => {
    expect(demoPickerMustReset('/', q(''), false)).toBe(false)
    expect(demoPickerMustReset('/owner/dashboard', q('fresh=1'), true)).toBe(false)
  })
})

describe('validateDemoEnv', () => {
  let snap: Record<string, string | undefined>

  beforeEach(() => {
    snap = snapshotDemoEnv()
  })

  afterEach(() => {
    restoreDemoEnv(snap)
  })

  it('is a no-op when demo is off', () => {
    delete process.env.DEMO_MODE
    delete process.env.NEXT_PUBLIC_DEMO_MODE
    process.env.NEXT_PUBLIC_APP_URL = 'https://mojo.example.com'
    expect(validateDemoEnv()).toEqual({ ok: true })
  })

  it('rejects Mojo app and Supabase URLs in demo', () => {
    process.env.DEMO_MODE = 'true'
    process.env.NEXT_PUBLIC_APP_URL = 'https://mojo-pms.vercel.app'
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://xyz.supabase.co'
    const appOnly = validateDemoEnv()
    expect(appOnly.ok).toBe(false)
    if (!appOnly.ok) {
      expect(appOnly.errors.some((e) => e.includes('NEXT_PUBLIC_APP_URL'))).toBe(true)
    }

    process.env.NEXT_PUBLIC_APP_URL = 'https://roomstral-demo.vercel.app'
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://mojo-project.supabase.co'
    const supabaseOnly = validateDemoEnv()
    expect(supabaseOnly.ok).toBe(false)
    if (!supabaseOnly.ok) {
      expect(supabaseOnly.errors.some((e) => e.includes('Supabase'))).toBe(true)
    }
  })

  it('accepts a Roomtral demo URL with no Mojo host', () => {
    process.env.DEMO_MODE = 'true'
    process.env.NEXT_PUBLIC_APP_URL = 'https://roomstral-demo.vercel.app'
    delete process.env.NEXT_PUBLIC_SUPABASE_URL
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    delete process.env.SUPABASE_SERVICE_ROLE_KEY
    expect(validateDemoEnv()).toEqual({ ok: true })
  })

  it('rejects public or service-role Supabase keys in demo', () => {
    process.env.DEMO_MODE = 'true'
    process.env.NEXT_PUBLIC_APP_URL = 'https://roomstral-demo.vercel.app'
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co'
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon'
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service'
    const result = validateDemoEnv()
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.errors.some((e) => e.includes('NEXT_PUBLIC_SUPABASE_URL'))).toBe(true)
      expect(result.errors.some((e) => e.includes('NEXT_PUBLIC_SUPABASE_ANON_KEY'))).toBe(true)
      expect(result.errors.some((e) => e.includes('SUPABASE_SERVICE_ROLE_KEY'))).toBe(true)
    }
  })
})

describe('shouldUseStubBrowserClient', () => {
  let snap: Record<string, string | undefined>

  beforeEach(() => {
    snap = snapshotDemoEnv()
  })

  afterEach(() => {
    restoreDemoEnv(snap)
  })

  it('is true in demo even when keys exist', () => {
    process.env.DEMO_MODE = 'true'
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co'
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon'
    expect(shouldUseStubBrowserClient()).toBe(true)
  })

  it('is true when keys are missing outside demo', () => {
    delete process.env.DEMO_MODE
    delete process.env.NEXT_PUBLIC_DEMO_MODE
    delete process.env.NEXT_PUBLIC_SUPABASE_URL
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    expect(shouldUseStubBrowserClient()).toBe(true)
  })

  it('is false for live with both public keys', () => {
    delete process.env.DEMO_MODE
    delete process.env.NEXT_PUBLIC_DEMO_MODE
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co'
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon'
    expect(shouldUseStubBrowserClient()).toBe(false)
  })
})

describe('demo property snapshot', () => {
  it('uses Harbor Suites for owner and guest', () => {
    const owner = demoPropertySnapshot('owner')
    expect(owner.profile?.name).toBe('Ama Owusu')
    expect(owner.properties.length).toBeGreaterThan(0)
    expect(owner.activeHotelId).toBe(DEMO_HOTEL_MAIN_ID)
    expect(owner.properties[0]?.name).toMatch(/Harbor/)

    const guest = demoPropertySnapshot('guest')
    expect(guest.profile).toBeNull()
    expect(guest.properties[0]?.id).toBe(DEMO_HOTEL_MAIN_ID)
  })
})

describe('demo stub client', () => {
  it('does not throw on chained realtime or queries', async () => {
    const client = createDemoStubClient()
    const channel = client.channel('test')
    channel.on('postgres_changes', {}, () => undefined).on('broadcast', {}, () => undefined)
    channel.subscribe()

    const { data, error } = await client.from('hotels').select('*').eq('id', 'x').maybeSingle()
    expect(error).toBeNull()
    expect(data).toBeNull()
  })

  it('createClient returns the stub when demo is on', async () => {
    const snap = snapshotDemoEnv()
    process.env.DEMO_MODE = 'true'
    delete process.env.NEXT_PUBLIC_SUPABASE_URL
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    const supabase = createClient()
    const { data } = await supabase.auth.getUser()
    expect(data.user).toBeNull()
    restoreDemoEnv(snap)
  })
})

describe('demo read adapter contracts', () => {
  it('includes paid invoices so MTD is not stub-zero', async () => {
    const { DEMO_INVOICES, getDemoDashboardData } = await import('@/lib/demo/fixtures')
    const paid = DEMO_INVOICES.filter((i) => i.payment_status === 'paid')
    expect(paid.length).toBeGreaterThanOrEqual(2)
    expect(paid.some((i) => i.total_amount === 2700)).toBe(true)
    expect(paid.some((i) => i.total_amount === 4600)).toBe(true)

    const dash = getDemoDashboardData()
    expect(dash.timelineBars.length).toBeGreaterThan(0)
    expect(dash.invoices.some((i) => i.payment_status === 'paid')).toBe(true)
  })

  it('exposes typed fixtures for remaining dashboard-cluster loaders', async () => {
    const page = await import('@/lib/demo/page-data')
    expect(page.getDemoGuestFeedback().rows.length).toBeGreaterThan(0)
    expect(page.getDemoGuestFeedback().averageRating).not.toBeNull()
    expect(page.getDemoAuditLog().length).toBeGreaterThan(0)
    expect(page.getDemoOpsInbox(page.getDemoHotelSettings().id).length).toBeGreaterThan(0)
    expect(page.getDemoRecentNightAudits().length).toBeGreaterThan(0)
    expect(page.getDemoPeriodAudits('monthly').length).toBeGreaterThan(0)
    expect(page.getDemoOccupancyTimeline().bars.length).toBeGreaterThan(0)
    expect(page.getDemoInventoryItems().some((i) => i.lowStock)).toBe(true)
    expect(page.getDemoHotelTaxRates('x').vat).toBeGreaterThan(0)
    expect(page.searchDemoGlobal('Akosua', 8, (await import('@/lib/demo/profiles')).DEMO_PROFILES.owner).some((r) => r.kind === 'guest')).toBe(true)
  })

  it('GRA and analytics derive from fixture invoices and dashboard KPIs', async () => {
    const { DEMO_INVOICES, getDemoDashboardData } = await import('@/lib/demo/fixtures')
    const { computeGraReports, computeGraReportsSummary } = await import('@/lib/data/gra-reports')
    const { computeAnalytics } = await import('@/lib/data/analytics')
    const reports = computeGraReports(DEMO_INVOICES)
    expect(reports.length).toBeGreaterThan(0)
    expect(reports.some((r) => r.taxAmount > 0)).toBe(true)
    const summary = computeGraReportsSummary(reports)
    expect(summary.taxPaidYtd).toBeGreaterThanOrEqual(0)

    const dash = getDemoDashboardData()
    const analytics = computeAnalytics({
      reservations: dash.reservations,
      metrics: dash.metrics,
      invoices: dash.invoices,
    })
    expect(analytics.totalRevenue).toBeGreaterThan(0)
    expect(analytics.weekly.length).toBeGreaterThan(0)
  })
})

describe('demo command adapter', () => {
  let snap: Record<string, string | undefined>

  beforeEach(() => {
    snap = snapshotDemoEnv()
  })

  afterEach(() => {
    restoreDemoEnv(snap)
  })

  it('returns the canonical readonly result only when demo is on', async () => {
    const { demoWriteBlocked, demoHttpBlocked } = await import('@/lib/demo/command')
    delete process.env.DEMO_MODE
    delete process.env.NEXT_PUBLIC_DEMO_MODE
    expect(demoWriteBlocked()).toBeNull()
    expect(demoHttpBlocked()).toBeNull()

    process.env.DEMO_MODE = 'true'
    const blocked = demoWriteBlocked()
    expect(blocked).toEqual({
      success: false,
      error: DEMO_READONLY_MESSAGE,
      code: DEMO_READONLY_CODE,
    })
    expect(demoHttpBlocked()?.status).toBe(403)
    expect(demoHttpBlocked()?.body.code).toBe(DEMO_READONLY_CODE)
  })

  it('createReservation / collectStayPayment / checkOutStay fail closed without login redirect', async () => {
    process.env.DEMO_MODE = 'true'
    const { createReservation } = await import('@/app/actions/reservations')
    const { collectStayPayment } = await import('@/app/actions/invoices')
    const { checkOutStay } = await import('@/app/actions/stays')

    const reservation = await createReservation({ guestName: 'Test' })
    expect(reservation.success).toBe(false)
    if (!reservation.success) {
      expect(reservation.error).toBe(DEMO_READONLY_MESSAGE)
    }

    const pay = await collectStayPayment({})
    expect(pay.success).toBe(false)
    if (!pay.success) expect(pay.error).toBe(DEMO_READONLY_MESSAGE)

    const checkout = await checkOutStay({
      reservationId: 'demo-res-001',
      paymentMethod: 'cash',
    })
    expect(checkout.success).toBe(false)
    if (!checkout.success) expect(checkout.error).toBe(DEMO_READONLY_MESSAGE)
  })
})

describe('loginPath session port', () => {
  let snap: Record<string, string | undefined>

  beforeEach(() => {
    snap = snapshotDemoEnv()
  })

  afterEach(() => {
    restoreDemoEnv(snap)
  })

  it('uses /login on live and / on demo', async () => {
    delete process.env.DEMO_MODE
    delete process.env.NEXT_PUBLIC_DEMO_MODE
    const { loginPath, loginPathFresh, loginLabel, unauthenticatedHomePath } =
      await import('@/lib/auth/paths')
    expect(loginPath()).toBe('/login')
    expect(loginPathFresh()).toBe('/login')
    expect(loginLabel()).toBe('Sign in')
    expect(unauthenticatedHomePath()).toBe('/')

    process.env.DEMO_MODE = 'true'
    process.env.NEXT_PUBLIC_DEMO_MODE = 'true'
    expect(loginPath()).toBe('/')
    expect(loginPathFresh()).toBe('/?fresh=1')
    expect(loginLabel()).toBe('Choose role')
    expect(unauthenticatedHomePath()).toBe('/?fresh=1')
  })
})

describe('demo identity session port', () => {
  let snap: Record<string, string | undefined>

  beforeEach(() => {
    snap = snapshotDemoEnv()
  })

  afterEach(() => {
    restoreDemoEnv(snap)
  })

  it('isDemoSession tracks DEMO_MODE only', async () => {
    const { isDemoSession } = await import('@/lib/demo/identity')
    delete process.env.DEMO_MODE
    delete process.env.NEXT_PUBLIC_DEMO_MODE
    expect(isDemoSession()).toBe(false)
    process.env.DEMO_MODE = 'true'
    expect(isDemoSession()).toBe(true)
  })

  it('loadDemoStaffIdentity is a no-op on live', async () => {
    delete process.env.DEMO_MODE
    delete process.env.NEXT_PUBLIC_DEMO_MODE
    const { loadDemoStaffIdentity, loadDemoGuestId, loadDemoGuestPortal } =
      await import('@/lib/demo/identity')
    expect(await loadDemoStaffIdentity()).toBeNull()
    expect(await loadDemoGuestId()).toBeNull()
    expect(await loadDemoGuestPortal()).toBeNull()
  })

  it('demoStaffMatchesRoles filters optional role lists', async () => {
    const { demoStaffMatchesRoles } = await import('@/lib/demo/identity')
    const profile = { role: 'owner' as const } as Parameters<typeof demoStaffMatchesRoles>[0]
    expect(demoStaffMatchesRoles(profile)).toBe(true)
    expect(demoStaffMatchesRoles(profile, ['owner'])).toBe(true)
    expect(demoStaffMatchesRoles(profile, ['manager'])).toBe(false)
  })
})
