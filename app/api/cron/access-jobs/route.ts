import { NextResponse } from 'next/server'
import { demoHttpBlocked } from '@/lib/demo/command'
import { authorizeCron } from '@/lib/cron/maintenance'
import { reclaimStaleAccessJobs } from '@/lib/access/jobs'

export async function GET(request: Request) {
  const demoBlocked = demoHttpBlocked()
  if (demoBlocked) return NextResponse.json(demoBlocked.body, { status: demoBlocked.status })
  if (!authorizeCron(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const result = await reclaimStaleAccessJobs()
    return NextResponse.json({ ok: true, ...result })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Access job reclaim failed'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
