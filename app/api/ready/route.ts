import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { validateCoreEnv, validateProductionEnv } from '@/lib/env'
import { isDemoMode, validateDemoEnv } from '@/lib/demo/enabled'
import { EXPECTED_SCHEMA_REVISION } from '@/lib/schema-revision'

export async function GET() {
  if (isDemoMode()) {
    const demo = validateDemoEnv()
    if (!demo.ok) {
      console.error('[ready] Demo env validation failed:', demo.errors.join('; '))
      return NextResponse.json({ status: 'not_ready', mode: 'demo' }, { status: 503 })
    }
    return NextResponse.json({
      status: 'ready',
      mode: 'demo',
      supabaseKeys: 'unset',
      timestamp: new Date().toISOString(),
    })
  }

  const core = validateCoreEnv()
  if (!core.ok) {
    console.error('[ready] Missing core env:', core.missing.join(', '))
    return NextResponse.json({ status: 'not_ready' }, { status: 503 })
  }

  if (process.env.NODE_ENV === 'production') {
    const prod = validateProductionEnv()
    if (!prod.ok) {
      console.error('[ready] Production env validation failed:', prod.errors.join('; '))
      return NextResponse.json({ status: 'not_ready' }, { status: 503 })
    }
  }

  try {
    const admin = createAdminClient()
    const { error } = await admin.from('hotels').select('id').limit(1)
    if (error) {
      console.error('[ready] Database check failed:', error.message)
      return NextResponse.json({ status: 'not_ready' }, { status: 503 })
    }

    const { data: revision, error: revisionError } = await admin.rpc('app_schema_revision')
    if (revisionError || revision !== EXPECTED_SCHEMA_REVISION) {
      console.error(
        '[ready] Schema revision',
        revision ?? 'missing',
        revisionError?.message ?? `expected ${EXPECTED_SCHEMA_REVISION}`,
      )
      return NextResponse.json({ status: 'not_ready' }, { status: 503 })
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Database unreachable'
    console.error('[ready] Database unreachable:', message)
    return NextResponse.json({ status: 'not_ready' }, { status: 503 })
  }

  return NextResponse.json({
    status: 'ready',
    schema: EXPECTED_SCHEMA_REVISION,
    timestamp: new Date().toISOString(),
  })
}
