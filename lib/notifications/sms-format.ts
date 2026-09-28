import { appUrl } from '@/lib/notifications/app-url'

/** Full app URL for SMS (https so the link is obvious and tappable). */
export function smsUrl(path: string): string {
  return appUrl(path)
}

export function smsGuestEnterUrl(token: string): string {
  return smsUrl(`/guest/enter?t=${encodeURIComponent(token)}`)
}

export function smsInviteUrl(token: string): string {
  return smsUrl(`/accept-invite?t=${encodeURIComponent(token)}`)
}

export function smsShortDate(isoDate: string): string {
  return new Date(isoDate + 'T12:00:00').toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

export function smsRoom(roomNumber: string | null | undefined): string {
  return roomNumber ? `Room ${roomNumber}` : 'Room TBC'
}

export function smsTruncate(text: string, max: number): string {
  const t = text.trim()
  if (t.length <= max) return t
  return `${t.slice(0, max - 1)}…`
}

/** Join SMS parts on separate lines so the message reads as full sentences. */
export function smsLine(...parts: Array<string | null | undefined | false>): string {
  return parts.filter(Boolean).join('\n')
}

export function formatStayAmount(totalGhs: number): string {
  return totalGhs.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

export function buildGuestCheckedOutSms(input: {
  guestName: string
  totalGhs: number
  paid: boolean
  followPath?: string | null
}): string {
  const amount = formatStayAmount(input.totalGhs)
  const payment = input.paid
    ? `Total GHS ${amount} — paid. Thank you!`
    : `Balance GHS ${amount} due. See front desk.`

  const followPath = input.followPath?.trim()
  const followUrl = followPath ? smsUrl(followPath.startsWith('/') ? followPath : `/${followPath}`) : null

  return smsLine(
    `MOJO: Thank you ${input.guestName.trim()}!`,
    'We hope you enjoyed your stay.',
    payment,
    followUrl && 'Follow us and leave a Google review:',
    followUrl,
  )
}
