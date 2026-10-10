export const MOJO_SOCIAL_LINKS = {
  facebook: 'https://web.facebook.com/profile.php?id=61573027521860',
  tiktok: 'https://www.tiktok.com/@mojoapartmentgh',
  instagram: 'https://www.instagram.com/mojoapartmentsgh/',
} as const

/** Main is the Place ID from the official write-a-review link. Annex is the GBP Knowledge Graph ID. */
const MOJO_GOOGLE_PLACE_IDS = {
  annex: '/g/11rcpkbhs7',
  main: 'ChIJ957YLJB_IBARkR018z1wbF4',
} as const

function writeReviewUrl(placeId: string): string {
  return `https://search.google.com/local/writereview?placeid=${encodeURIComponent(placeId)}`
}

/** Opens Google’s write-a-review form, not the generic Maps listing. */
export const MOJO_GOOGLE_REVIEW_URLS = {
  annex: writeReviewUrl(MOJO_GOOGLE_PLACE_IDS.annex),
  main: writeReviewUrl(MOJO_GOOGLE_PLACE_IDS.main),
} as const

export type MojoGoogleProperty = keyof typeof MOJO_GOOGLE_REVIEW_URLS

/** Annex Tema Com 26 when the hotel name mentions annex; otherwise Main. */
export function googleReviewPropertyForHotelName(hotelName: string): MojoGoogleProperty {
  return /\bannex\b/i.test(hotelName.trim()) ? 'annex' : 'main'
}

export function googleReviewUrlForHotelName(hotelName: string): string {
  return MOJO_GOOGLE_REVIEW_URLS[googleReviewPropertyForHotelName(hotelName)]
}

export function googleReviewLabelForHotelName(hotelName: string): string {
  return googleReviewPropertyForHotelName(hotelName) === 'annex'
    ? 'Mojo Apartment Annex, Tema Com 26'
    : 'Mojo Apartments, Main'
}
