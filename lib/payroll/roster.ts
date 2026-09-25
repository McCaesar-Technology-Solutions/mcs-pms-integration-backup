/** Who belongs on a draft pay run. Pure so payroll inclusion can be tested without a database. */

export interface PayRunCompensationInput {
  id: string
  profileId: string | null
  payrollActive: boolean
  baseAmount: number
}

export interface PayRunPerson {
  profileId: string | null
  compensationId: string | null
  baseAmount: number
  commission: number
}

export function selectPayRunPeople(input: {
  compensation: PayRunCompensationInput[]
  /** Software accounts that are still active. */
  activeProfileIds: ReadonlySet<string>
  commissionByProfile: ReadonlyMap<string, number>
}): PayRunPerson[] {
  const people: PayRunPerson[] = []
  const coveredProfiles = new Set<string>()

  for (const comp of input.compensation) {
    if (!comp.payrollActive) continue

    if (comp.profileId) {
      if (!input.activeProfileIds.has(comp.profileId)) continue
      coveredProfiles.add(comp.profileId)
      people.push({
        profileId: comp.profileId,
        compensationId: comp.id,
        baseAmount: comp.baseAmount,
        commission: input.commissionByProfile.get(comp.profileId) ?? 0,
      })
      continue
    }

    people.push({
      profileId: null,
      compensationId: comp.id,
      baseAmount: comp.baseAmount,
      commission: 0,
    })
  }

  for (const [profileId, commission] of input.commissionByProfile) {
    if (coveredProfiles.has(profileId)) continue
    if (commission <= 0) continue
    people.push({
      profileId,
      compensationId: null,
      baseAmount: 0,
      commission,
    })
  }

  return people
}
