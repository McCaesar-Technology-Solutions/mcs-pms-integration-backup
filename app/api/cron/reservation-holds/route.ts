import { NextResponse } from 'next/server'
import { demoHttpBlocked } from '@/lib/demo/command'
import { authorizeCron } from '@/lib/cron/maintenance'
import { processExpiredReservationHolds } from '@/lib/cron/reservation-lifecycle'

export async function GET(request: Request) {
  const demoBlocked = demoHttpBlocked()
  if (demoBlocked) return NextResponse.json(demoBlocked.body, { status: demoBlocked.status })
  if (!authorizeCron(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const result = await processExpiredReservationHolds()
    return NextResponse.json({ ok: true, ...result, timestamp: new Date().toISOString() })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Hold expiry job failed'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
