import { NextResponse } from 'next/server'
import { demoHttpBlocked } from '@/lib/demo/command'
import { authorizeCron } from '@/lib/cron/maintenance'
import { pushWebsiteOccupancyForAllMappedHotels } from '@/lib/website/push-occupancy'

export const runtime = 'nodejs'
export const maxDuration = 60

export async function GET(request: Request) {
  const demoBlocked = demoHttpBlocked()
  if (demoBlocked) return NextResponse.json(demoBlocked.body, { status: demoBlocked.status })
  if (!authorizeCron(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const result = await pushWebsiteOccupancyForAllMappedHotels()
    return NextResponse.json({
      ok: true,
      ...result,
      timestamp: new Date().toISOString(),
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Website occupancy sync failed'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
