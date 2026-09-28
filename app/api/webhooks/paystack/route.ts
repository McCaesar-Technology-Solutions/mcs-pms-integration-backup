import { NextResponse } from 'next/server'
import { demoHttpBlocked } from '@/lib/demo/command'
import { createAdminClient } from '@/lib/supabase/admin'
import { isPaymentsEnabled } from '@/lib/payments/enabled'
import { getPaymentProvider } from '@/lib/payments/get-provider'
import { processPaystackWebhookEvent } from '@/lib/payments/process-webhook'

export const runtime = 'nodejs'

/**
 * Paystack webhook.
 * Authorization comes entirely from HMAC signature verification (not RLS / session).
 * Signature must be checked before any DB work. Use createAdminClient only after verify.
 */
export async function POST(request: Request) {
  const demoBlocked = demoHttpBlocked()
  if (demoBlocked) return NextResponse.json(demoBlocked.body, { status: demoBlocked.status })
  if (!isPaymentsEnabled()) {
    return NextResponse.json({ error: 'Payments disabled' }, { status: 503 })
  }

  const rawBody = await request.text()
  const signatureHeader = request.headers.get('x-paystack-signature') ?? ''

  const provider = getPaymentProvider('paystack')
  if (!provider.verifySignature(rawBody, signatureHeader)) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
  }

  const event = provider.parseWebhookEvent(rawBody)
  const admin = createAdminClient()
  const result = await processPaystackWebhookEvent(admin, event)

  if (!result.handled) {
    console.error('[paystack-webhook]', result.error, event.reference)
    if (result.failClosed) {
      return NextResponse.json({ error: result.error }, { status: 409 })
    }
  }

  return NextResponse.json({ ok: true })
}
