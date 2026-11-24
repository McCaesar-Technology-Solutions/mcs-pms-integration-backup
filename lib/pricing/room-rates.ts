import type { createAdminClient } from '@/lib/supabase/admin'
import type { RateType } from '@/lib/pricing/stay-totals'

type AdminClient = ReturnType<typeof createAdminClient>

export interface RoomRates {
  nightlyRate: number
  weeklyRate: number
  monthlyRate: number
  annualRate: number
}

export type RoomRateSource = {
  nightly_rate?: number | null
  weekly_rate?: number | null
  monthly_rate?: number | null
  annual_rate?: number | null
}

export type CategoryRateSource = {
  default_nightly_rate?: number | null
  default_weekly_rate?: number | null
  default_monthly_rate?: number | null
  default_annual_rate?: number | null
} | null

/**
 * Category rates are the standard price. Room rate columns are retained for history
 * and are not applied to new quotations.
 */
export function resolveRoomRates(
  _room: RoomRateSource | null | undefined,
  category: CategoryRateSource = null,
): RoomRates {
  return {
    nightlyRate: Number(category?.default_nightly_rate ?? 0),
    weeklyRate: Number(category?.default_weekly_rate ?? 0),
    monthlyRate: Number(category?.default_monthly_rate ?? 0),
    annualRate: Number(category?.default_annual_rate ?? 0),
  }
}

export async function getCategoryRates(
  admin: AdminClient,
  categoryId: string | null | undefined,
): Promise<RoomRates> {
  if (!categoryId) {
    return { nightlyRate: 0, weeklyRate: 0, monthlyRate: 0, annualRate: 0 }
  }
  const { data } = await admin
    .from('room_categories')
    .select(
      'default_nightly_rate, default_weekly_rate, default_monthly_rate, default_annual_rate',
    )
    .eq('id', categoryId)
    .maybeSingle()
  return resolveRoomRates(null, data)
}

export async function getRoomRates(
  admin: AdminClient,
  roomId: string,
  hotelId?: string,
): Promise<RoomRates> {
  let query = admin
    .from('rooms')
    .select(
      'nightly_rate, weekly_rate, monthly_rate, annual_rate, room_categories(default_nightly_rate, default_weekly_rate, default_monthly_rate, default_annual_rate)',
    )
    .eq('id', roomId)
  if (hotelId) query = query.eq('hotel_id', hotelId)
  const { data } = await query.maybeSingle()

  const cat = data?.room_categories as CategoryRateSource

  return resolveRoomRates(data, cat)
}

export function effectiveRatesForBooking(
  rateType: RateType,
  nightlyRate: number,
  weeklyRate: number,
  monthlyRate: number,
  roomRates: RoomRates,
  annualRate = 0,
): RoomRates {
  void rateType
  void nightlyRate
  void weeklyRate
  void monthlyRate
  void annualRate
  return { ...roomRates }
}
