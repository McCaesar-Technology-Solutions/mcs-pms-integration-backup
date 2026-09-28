import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import {
  isStaffRole,
  ROLE_HOME,
  roleRequiredPath,
  STAFF_ROLES,
} from '@/lib/auth/roles'
import { legacyPathForRole } from '@/lib/auth/legacy-redirect'
import {
  isMfaPath,
  mfaGateForRole,
  mfaRedirectPath,
  type MfaMethod,
} from '@/lib/auth/mfa'
import { buildMfaStatus } from '@/lib/auth/mfa-status'
import { mfaRedirectIfNeeded } from '@/lib/auth/mfa-server'
import { isPublicSignupAllowed } from '@/lib/env'
import { DEMO_ROLE_COOKIE, type DemoPersona } from '@/lib/demo/constants'
import { isDemoMode } from '@/lib/demo/enabled'
import { isDemoPersona } from '@/lib/demo/constants'
import { demoAccessCookieOptions, readDemoAccess } from '@/lib/demo/invite'
import { DEMO_ACCESS_COOKIE } from '@/lib/demo/constants'
import { demoPickerMustReset } from '@/lib/demo/session'
import type { Database } from '@/lib/supabase/types'
import type { UserRole } from '@/types'

const PUBLIC_PATHS = [
  '/login',
  '/accept-invite',
  '/signup',
  '/forgot-password',
  '/privacy',
  '/terms',
  '/follow',
]
const GUEST_PREFIX = '/guest'

const LEGACY_STAFF_PATHS = [
  '/dashboard',
  '/reservations',
  '/bookings',
  '/guests',
  '/housekeeping',
  '/billing',
  '/channels',
  '/gra-reports',
  '/analytics',
  '/settings',
]

async function loadStaffProfile(supabase: ReturnType<typeof createServerClient<Database>>, userId: string) {
  const { data: profile } = await supabase
    .from('profiles')
    .select('role, is_active, phone, email, mfa_enabled, mfa_method, mfa_totp_secret, hotel_id, onboarding_completed_at')
    .eq('id', userId)
    .maybeSingle()

  if (!profile?.role) return null

  return {
    role: profile.role as UserRole,
    is_active: profile.is_active,
    phone: profile.phone,
    email: profile.email,
    mfa_enabled: profile.mfa_enabled,
    mfa_method: profile.mfa_method as MfaMethod | null,
    mfa_totp_secret: profile.mfa_totp_secret,
    hotel_id: profile.hotel_id,
    onboarding_completed_at: profile.onboarding_completed_at,
  }
}

function readDemoPersona(request: NextRequest): DemoPersona | null {
  const raw = request.cookies.get(DEMO_ROLE_COOKIE)?.value
  return isDemoPersona(raw) ? raw : null
}

const DEMO_OPEN_PATHS = ['/invite', '/privacy', '/terms']

/** Fixture demo: invite pass, then cookie persona. No Supabase session. */
async function updateDemoSession(request: NextRequest) {
  const { pathname } = request.nextUrl
  const token = pathname === '/invite' ? request.nextUrl.searchParams.get('t') : null

  if (token) {
    const redeemed = await readDemoAccess(token)
    if (redeemed.ok) {
      const url = request.nextUrl.clone()
      url.pathname = '/'
      url.search = ''
      const entered = NextResponse.redirect(url)
      entered.cookies.set(DEMO_ACCESS_COOKIE, token, demoAccessCookieOptions(redeemed.maxAge))
      return entered
    }
    const denied = request.nextUrl.clone()
    denied.pathname = '/invite'
    denied.search = ''
    denied.searchParams.set('error', redeemed.reason)
    return NextResponse.redirect(denied)
  }

  const access = await readDemoAccess(request.cookies.get(DEMO_ACCESS_COOKIE)?.value)
  if (!access.ok) {
    if (DEMO_OPEN_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`))) {
      return NextResponse.next({ request })
    }
    return NextResponse.redirect(new URL('/invite', request.url))
  }

  if (pathname === '/invite') {
    return NextResponse.redirect(new URL('/', request.url))
  }

  // Entry/picker must never inherit a leftover persona. Clear demo_role on every `/`
  // visit (marketing CTA, Switch role, or a direct open). `?fresh=1` is still accepted
  // and stripped from the URL for clean bookmarks.
  if (pathname === '/' || pathname === '') {
    if (
      demoPickerMustReset(pathname, request.nextUrl.searchParams, Boolean(readDemoPersona(request)))
    ) {
      const url = request.nextUrl.clone()
      url.search = ''
      const cleared = NextResponse.redirect(url)
      cleared.cookies.set(DEMO_ROLE_COOKIE, '', {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: 0,
      })
      return cleared
    }

    return NextResponse.next({ request })
  }

  const response = NextResponse.next({ request })
  const persona = readDemoPersona(request)

  if (pathname.startsWith('/api/')) {
    return response
  }

  if (pathname.startsWith(GUEST_PREFIX)) {
    if (persona === 'guest') return response
    if (!persona) {
      return NextResponse.redirect(new URL('/', request.url))
    }
    // Staff persona visiting guest routes — send them home
    if (isStaffRole(persona)) {
      return NextResponse.redirect(new URL(ROLE_HOME[persona], request.url))
    }
    return NextResponse.redirect(new URL('/', request.url))
  }

  if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    if (persona && isStaffRole(persona)) {
      return NextResponse.redirect(new URL(ROLE_HOME[persona], request.url))
    }
    if (persona === 'guest') {
      return NextResponse.redirect(new URL('/guest', request.url))
    }
    // Demo uses role picker on `/`, not `/login`
    if (pathname === '/login' || pathname.startsWith('/login/')) {
      return NextResponse.redirect(new URL('/', request.url))
    }
    return response
  }

  if (pathname.startsWith('/get-started') || isMfaPath(pathname)) {
    if (persona && isStaffRole(persona)) {
      return NextResponse.redirect(new URL(ROLE_HOME[persona], request.url))
    }
    return NextResponse.redirect(new URL('/', request.url))
  }

  const required = roleRequiredPath(pathname)
  const isLegacyStaff =
    LEGACY_STAFF_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))

  if (isLegacyStaff) {
    if (!persona || persona === 'guest' || !isStaffRole(persona)) {
      return NextResponse.redirect(new URL('/', request.url))
    }
    return NextResponse.redirect(new URL(legacyPathForRole(pathname, persona), request.url))
  }

  if (required) {
    if (!persona || persona === 'guest') {
      return NextResponse.redirect(new URL('/', request.url))
    }
    if (!isStaffRole(persona)) {
      return NextResponse.redirect(new URL('/', request.url))
    }
    if (required === 'staff') {
      return response
    }
    if (persona !== required) {
      return NextResponse.redirect(new URL(ROLE_HOME[persona], request.url))
    }
    return response
  }

  if (
    pathname.startsWith('/owner') ||
    pathname.startsWith('/manager') ||
    pathname.startsWith('/technician') ||
    pathname.startsWith('/receptionist') ||
    pathname.startsWith('/mobile')
  ) {
    if (!persona || persona === 'guest' || !isStaffRole(persona)) {
      return NextResponse.redirect(new URL('/', request.url))
    }
  }

  return response
}

export async function updateSession(request: NextRequest) {
  const { pathname } = request.nextUrl

  if (pathname.startsWith('/api/health') || pathname.startsWith('/api/ready')) {
    return NextResponse.next({ request })
  }

  if (isDemoMode()) {
    return await updateDemoSession(request)
  }

  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    return new NextResponse('Service misconfigured', { status: 503 })
  }

  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (cookiesToSet) => {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options),
          )
        },
      },
    },
  )

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (pathname.startsWith(GUEST_PREFIX)) {
    return supabaseResponse
  }

  if (pathname.startsWith('/auth/') || pathname === '/reset-password') {
    return supabaseResponse
  }

  if (
    (pathname === '/signup' || pathname.startsWith('/signup/')) &&
    !isPublicSignupAllowed()
  ) {
    const loginUrl = new URL('/login', request.url)
    loginUrl.searchParams.set('error', 'signup_disabled')
    return NextResponse.redirect(loginUrl)
  }

  if (isMfaPath(pathname)) {
    if (!user) {
      return NextResponse.redirect(new URL('/login', request.url))
    }

    const profile = await loadStaffProfile(supabase, user.id)
    if (!profile || profile.is_active === false) {
      return NextResponse.redirect(new URL('/login', request.url))
    }

    const status = await buildMfaStatus(supabase, user.id, profile)
    const gate = mfaGateForRole(profile.role, status)

    if (gate === 'verify' && pathname.startsWith('/verify-mfa')) {
      return supabaseResponse
    }
    if (gate === 'enroll' && pathname.startsWith('/enroll-mfa')) {
      return supabaseResponse
    }
    if (gate === 'ok') {
      return NextResponse.redirect(new URL(ROLE_HOME[profile.role], request.url))
    }

    const target = mfaRedirectPath(
      profile.role,
      status,
      ROLE_HOME[profile.role],
      request.nextUrl.searchParams.get('next') ?? undefined,
    )
    return NextResponse.redirect(new URL(target, request.url))
  }

  if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    if (user) {
      const profile = await loadStaffProfile(supabase, user.id)
      if (profile?.is_active !== false && profile && isStaffRole(profile.role)) {
        const mfaTarget = await mfaRedirectIfNeeded(
          supabase,
          user.id,
          profile,
          ROLE_HOME[profile.role],
          request.url,
        )
        if (mfaTarget) {
          return NextResponse.redirect(mfaTarget)
        }
        return NextResponse.redirect(new URL(ROLE_HOME[profile.role], request.url))
      }
    }
    return supabaseResponse
  }

  if (pathname.startsWith('/get-started')) {
    if (!user) {
      const loginUrl = new URL('/login', request.url)
      loginUrl.searchParams.set('next', '/get-started')
      return NextResponse.redirect(loginUrl)
    }

    const profile = await loadStaffProfile(supabase, user.id)
    if (!profile || profile.is_active === false || profile.role !== 'owner') {
      if (profile && isStaffRole(profile.role)) {
        return NextResponse.redirect(new URL(ROLE_HOME[profile.role], request.url))
      }
      return NextResponse.redirect(new URL('/login', request.url))
    }

    if (profile.onboarding_completed_at) {
      return NextResponse.redirect(new URL('/owner/dashboard', request.url))
    }

    return supabaseResponse
  }

  const required = roleRequiredPath(pathname)
  const isLegacyStaff =
    LEGACY_STAFF_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))

  if (isLegacyStaff) {
    if (!user) {
      const loginUrl = new URL('/login', request.url)
      loginUrl.searchParams.set('next', pathname)
      return NextResponse.redirect(loginUrl)
    }

    const profile = await loadStaffProfile(supabase, user.id)
    if (profile?.is_active !== false && profile && isStaffRole(profile.role)) {
      const target = legacyPathForRole(pathname, profile.role)
      return NextResponse.redirect(new URL(target, request.url))
    }

    return NextResponse.redirect(new URL('/login', request.url))
  }

  if (required) {
    if (!user) {
      const loginUrl = new URL('/login', request.url)
      loginUrl.searchParams.set('next', pathname)
      return NextResponse.redirect(loginUrl)
    }

    const profile = await loadStaffProfile(supabase, user.id)

    if (!profile || profile.is_active === false) {
      await supabase.auth.signOut()
      const loginUrl = new URL('/login', request.url)
      loginUrl.searchParams.set('error', 'disabled')
      return NextResponse.redirect(loginUrl)
    }

    if (required === 'staff') {
      if (!STAFF_ROLES.includes(profile.role)) {
        return NextResponse.redirect(new URL('/login', request.url))
      }
    } else if (profile.role !== required) {
      if (isStaffRole(profile.role)) {
        return NextResponse.redirect(new URL(ROLE_HOME[profile.role], request.url))
      }
      return NextResponse.redirect(new URL('/login', request.url))
    }

    const mfaTarget = await mfaRedirectIfNeeded(
      supabase,
      user.id,
      profile,
      pathname,
      request.url,
    )
    if (mfaTarget) {
      return NextResponse.redirect(mfaTarget)
    }

    if (
      profile.role === 'owner' &&
      !profile.onboarding_completed_at &&
      !pathname.startsWith('/get-started')
    ) {
      return NextResponse.redirect(new URL('/get-started', request.url))
    }

    return supabaseResponse
  }

  if (
    pathname.startsWith('/owner') ||
    pathname.startsWith('/manager') ||
    pathname.startsWith('/technician') ||
    pathname.startsWith('/receptionist') ||
    pathname.startsWith('/mobile')
  ) {
    if (!user) {
      const loginUrl = new URL('/login', request.url)
      loginUrl.searchParams.set('next', pathname)
      return NextResponse.redirect(loginUrl)
    }

    const profile = await loadStaffProfile(supabase, user.id)
    if (profile && profile.is_active !== false) {
      const mfaTarget = await mfaRedirectIfNeeded(
        supabase,
        user.id,
        profile,
        pathname,
        request.url,
      )
      if (mfaTarget) {
        return NextResponse.redirect(mfaTarget)
      }
    }
  }

  return supabaseResponse
}
