import { describe, expect, it } from 'vitest'
import {
  canSwitchMfaMethodDuringChallenge,
  isMfaMethod,
  MFA_METHOD_LABELS,
  canEnrollMfa,
  mfaGateForRole,
  mfaRedirectPath,
  safeMfaNext,
  userNeedsMfa,
} from '@/lib/auth/mfa'
import { hashOtp, hashSessionKey } from '@/lib/auth/mfa-sms'

describe('userNeedsMfa', () => {
  it('applies when opted in for non-privileged roles', () => {
    expect(userNeedsMfa('technician', false)).toBe(false)
    expect(userNeedsMfa('technician', true)).toBe(true)
  })

  it('requires owner/manager/receptionist even when not enabled', () => {
    expect(userNeedsMfa('owner', false)).toBe(true)
    expect(userNeedsMfa('manager', false)).toBe(true)
    expect(userNeedsMfa('receptionist', false)).toBe(true)
    expect(userNeedsMfa('technician', false)).toBe(false)
  })
})

describe('canEnrollMfa', () => {
  it('allows all staff roles', () => {
    expect(canEnrollMfa('technician')).toBe(true)
    expect(canEnrollMfa('owner')).toBe(true)
  })
})

describe('mfaGateForRole', () => {
  const off = {
    applies: false,
    method: null,
    hasPhone: true,
    hasEmail: true,
    hasTotp: false,
    sessionVerified: false,
  }
  const smsNeedsPhone = {
    applies: true,
    method: 'sms' as const,
    hasPhone: false,
    hasEmail: true,
    hasTotp: false,
    sessionVerified: false,
  }
  const emailNeedsAddress = {
    applies: true,
    method: 'email' as const,
    hasPhone: true,
    hasEmail: false,
    hasTotp: false,
    sessionVerified: false,
  }
  const smsNeedsVerify = {
    applies: true,
    method: 'sms' as const,
    hasPhone: true,
    hasEmail: true,
    hasTotp: false,
    sessionVerified: false,
  }
  const done = {
    applies: true,
    method: 'sms' as const,
    hasPhone: true,
    hasEmail: true,
    hasTotp: false,
    sessionVerified: true,
  }

  it('skips when MFA is off', () => {
    expect(mfaGateForRole('owner', off)).toBe('ok')
  })

  it('forces phone setup for SMS without a number', () => {
    expect(mfaGateForRole('owner', smsNeedsPhone)).toBe('enroll')
  })

  it('forces email setup when address is missing', () => {
    expect(mfaGateForRole('owner', emailNeedsAddress)).toBe('enroll')
  })

  it('forces verify when setup is complete but session is new', () => {
    expect(mfaGateForRole('manager', smsNeedsVerify)).toBe('verify')
  })

  it('allows access when session is verified', () => {
    expect(mfaGateForRole('owner', done)).toBe('ok')
  })
})

describe('mfaRedirectPath', () => {
  it('builds settings URLs with a safe next param', () => {
    expect(
      mfaRedirectPath(
        'owner',
        {
          applies: true,
          method: 'sms',
          hasPhone: false,
          hasEmail: true,
          hasTotp: false,
          sessionVerified: false,
        },
        '/owner/dashboard',
        '/owner/billing',
      ),
    ).toBe('/enroll-mfa?next=%2Fowner%2Fbilling')

    expect(
      mfaRedirectPath(
        'manager',
        {
          applies: true,
          method: 'sms',
          hasPhone: true,
          hasEmail: true,
          hasTotp: false,
          sessionVerified: false,
        },
        '/manager/dashboard',
      ),
    ).toBe('/verify-mfa?next=%2Fmanager%2Fdashboard')
  })
})

describe('safeMfaNext', () => {
  it('rejects open redirects and auth pages', () => {
    expect(safeMfaNext('https://evil.com', '/home')).toBe('/home')
    expect(safeMfaNext('//evil.com', '/home')).toBe('/home')
    expect(safeMfaNext('/owner/settings', '/home')).toBe('/owner/settings')
    expect(safeMfaNext('/login', '/owner/dashboard')).toBe('/owner/dashboard')
  })
})

describe('MFA method labels', () => {
  it('includes SMS and email options', () => {
    expect(MFA_METHOD_LABELS.sms).toMatch(/SMS/i)
    expect(MFA_METHOD_LABELS.email).toMatch(/email/i)
  })
})

describe('canSwitchMfaMethodDuringChallenge', () => {
  it('allows a first-time setup to change SMS or email before any successful 2FA', () => {
    expect(
      canSwitchMfaMethodDuringChallenge({ sessionVerified: false, hasCompletedSetup: false }),
    ).toBe(true)
  })

  it('blocks switching after setup is complete or this session is already verified', () => {
    expect(
      canSwitchMfaMethodDuringChallenge({ sessionVerified: false, hasCompletedSetup: true }),
    ).toBe(false)
    expect(
      canSwitchMfaMethodDuringChallenge({ sessionVerified: true, hasCompletedSetup: false }),
    ).toBe(false)
    expect(
      canSwitchMfaMethodDuringChallenge({ sessionVerified: true, hasCompletedSetup: true }),
    ).toBe(false)
  })
})

describe('isMfaMethod', () => {
  it('accepts sms and email only', () => {
    expect(isMfaMethod('sms')).toBe(true)
    expect(isMfaMethod('email')).toBe(true)
    expect(isMfaMethod('totp')).toBe(false)
    expect(isMfaMethod(null)).toBe(false)
  })
})

describe('mfa-sms hashing', () => {
  it('hashes OTP codes and session keys deterministically', async () => {
    expect(await hashOtp('123456')).toBe(await hashOtp('123456'))
    expect(await hashSessionKey('refresh-token')).toBe(await hashSessionKey('refresh-token'))
  })
})
