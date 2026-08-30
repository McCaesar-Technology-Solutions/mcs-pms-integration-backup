import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { FollowSocialsPage } from '@/components/guest/follow-socials-page'
import { getHotelFollowBySlug } from '@/lib/data/hotel-follow'
import { isValidGuestPortalSlug } from '@/lib/guest-portal'

export const metadata: Metadata = {
  title: 'Follow Mojo — MOJO APARTMENTS',
  description: 'Follow Mojo Apartments on socials and leave a Google review after your stay.',
}

export default async function FollowPropertyPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const normalized = slug.trim().toLowerCase()

  if (!isValidGuestPortalSlug(normalized)) {
    notFound()
  }

  const hotel = await getHotelFollowBySlug(normalized)
  if (!hotel) {
    notFound()
  }

  return <FollowSocialsPage hotelName={hotel.hotelName} />
}
