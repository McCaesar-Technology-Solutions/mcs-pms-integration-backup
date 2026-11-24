import { describe, expect, it } from 'vitest'
import {
  buildListingMapPushPayload,
  listingMapPayloadGuestKeys,
} from '@/lib/website/push-listing-maps'

describe('listing map push payload', () => {
  it('carries verified PMS capacity and no guest fields', () => {
    const payload = buildListingMapPushPayload('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', {
      hotelId: '11111111-1111-4111-8111-111111111111',
      categoryId: '33333333-3333-4333-8333-333333333333',
      categoryName: 'Deluxe',
      sellableUnitCount: 2,
    })
    expect(payload).toMatchObject({
      tenant: 'production',
      active: true,
      sellableUnitCount: 2,
      capacityVerified: true,
    })
    expect(listingMapPayloadGuestKeys(payload)).toEqual([])
  })
})
