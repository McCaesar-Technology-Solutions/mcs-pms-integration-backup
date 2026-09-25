import { describe, expect, it } from 'vitest'
import { selectPayRunPeople } from '@/lib/payroll/roster'

const account = {
  id: 'comp-account',
  profileId: 'profile-1',
  payrollActive: true,
  baseAmount: 2000,
}

const offSystem = {
  id: 'comp-off',
  profileId: null,
  payrollActive: true,
  baseAmount: 800,
}

describe('selectPayRunPeople', () => {
  it('includes payroll-only staff and active software accounts', () => {
    const people = selectPayRunPeople({
      compensation: [account, offSystem],
      activeProfileIds: new Set(['profile-1']),
      commissionByProfile: new Map([['profile-1', 40]]),
    })

    expect(people).toEqual([
      {
        profileId: 'profile-1',
        compensationId: 'comp-account',
        baseAmount: 2000,
        commission: 40,
      },
      {
        profileId: null,
        compensationId: 'comp-off',
        baseAmount: 800,
        commission: 0,
      },
    ])
  })

  it('skips inactive payroll-only staff and inactive software accounts', () => {
    const people = selectPayRunPeople({
      compensation: [
        { ...offSystem, payrollActive: false },
        { ...account, profileId: 'profile-gone' },
      ],
      activeProfileIds: new Set(['profile-1']),
      commissionByProfile: new Map(),
    })

    expect(people).toEqual([])
  })

  it('still pays accrued commission for a profile without an active pay profile', () => {
    const people = selectPayRunPeople({
      compensation: [],
      activeProfileIds: new Set(),
      commissionByProfile: new Map([['profile-2', 25]]),
    })

    expect(people).toEqual([
      {
        profileId: 'profile-2',
        compensationId: null,
        baseAmount: 0,
        commission: 25,
      },
    ])
  })
})
