/**
 * CP-A05.28 PMS-side isolated E2E against disposable a0528_pms via PostgREST.
 * No Resend/Paystack. Does not touch hosted databases.
 */
import { createClient } from '@supabase/supabase-js'
import { createHmac, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { quoteWebsiteStay, quoteWebsiteStayFromSnapshot } from '@/lib/website/quote-stay'
import { ingestWebsiteEnquiry, confirmWebsiteEnquiry } from '@/lib/website/ingest-enquiry'
import { authorizeWebsiteSync } from '@/lib/website/authorize'
import { websiteStayQuoteCanonical } from '@/lib/website/quote-fingerprint'
import {
  annualBillingPeriodEnd,
  calculateStayTotal,
  AnnualBillingPeriodError,
} from '@/lib/pricing/stay-totals'

const PGBIN = '/opt/homebrew/opt/postgresql@16/bin'
const PGPORT = '55322'
const PMS_DB = 'a0528_pms'
const SECRET = process.env.WEBSITE_SYNC_SECRET || 'cp-a05-28-isolated-sync-secret'
const JWT_SECRET = 'super-secret-jwt-token-with-at-least-32-characters-long'

const PROP = '08e6fe2f-70fa-4099-bd77-ece7ccf970e7'
const PROP_NO_ANNUAL = '9409f0f0-cc38-4127-b8a8-2af9719465d3'
const PROP_ZERO = '5f3fd018-5ade-4487-98cc-eee392f05055'
const HOTEL = '21c2cbe7-3614-4714-b4be-b100328d9e32'
const CAT = '95c80f4c-5b6a-49a0-ada8-788b761a8d82'
const ROOM2 = '3c235a23-08b0-4340-9418-eff12f25989f'

const results: { ok: boolean; name: string; detail?: string }[] = []
function pass(name: string, detail = '') {
  results.push({ ok: true, name, detail })
  console.log(`PASS ${name}${detail ? ` — ${detail}` : ''}`)
}
function fail(name: string, detail: string) {
  results.push({ ok: false, name, detail })
  console.error(`FAIL ${name} — ${detail}`)
}
function assert(name: string, cond: unknown, detail = '') {
  if (cond) pass(name, detail)
  else fail(name, detail || 'assertion failed')
}

function psql(sql: string) {
  return execFileSync(
    `${PGBIN}/psql`,
    ['-h', '127.0.0.1', '-p', PGPORT, '-U', 'postgres', '-d', PMS_DB, '-v', 'ON_ERROR_STOP=1', '-tA', '-c', sql],
    { env: { ...process.env, PGPASSWORD: 'postgres' }, encoding: 'utf8' },
  ).trim()
}

function mintServiceJwt() {
  const b64url = (v: string) => Buffer.from(v).toString('base64url')
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const payload = b64url(
    JSON.stringify({
      role: 'service_role',
      iss: 'supabase',
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
  )
  const data = `${header}.${payload}`
  const sig = createHmac('sha256', JWT_SECRET).update(data).digest('base64url')
  return `${data}.${sig}`
}

process.env.WEBSITE_SYNC_SECRET = SECRET
// Proxy strips /rest/v1 for bare PostgREST on 18198.
process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://127.0.0.1:18208'
process.env.SUPABASE_SERVICE_ROLE_KEY = mintServiceJwt()
delete process.env.RESEND_API_KEY
delete process.env.RESEND_FROM

async function ensureProxy() {
  try {
    const res = await fetch('http://127.0.0.1:18208/rest/v1/room_categories')
    if (res.ok) return
  } catch {
    /* start below */
  }
  const { spawn } = await import('node:child_process')
  const child = spawn(
    'node',
    ['/Users/gideon/Documents/web design projects/mojo hotels/scripts/cp-a05-28-rest-proxy.mjs'],
    { detached: true, stdio: 'ignore' },
  )
  child.unref()
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 100))
    try {
      const res = await fetch('http://127.0.0.1:18208/rest/v1/room_categories')
      if (res.ok) return
    } catch {
      /* retry */
    }
  }
  throw new Error('cp-a05-28 rest proxy failed to start')
}

async function main() {
  console.log('=== CP-A05.28 PMS isolated E2E ===')
  await ensureProxy()
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { 'x-cp-a05-28-target': 'pms' } },
  })

  assert(
    'room override fixture present',
    Number(psql(`select nightly_rate from rooms where number='G-OV'`)) === 999,
    psql(`select nightly_rate from rooms where number='G-OV'`),
  )

  const snap = quoteWebsiteStayFromSnapshot({
    propertyId: PROP,
    hotelId: HOTEL,
    categoryId: CAT,
    checkIn: '2028-06-01',
    checkOut: '2028-06-04',
    categoryRates: { nightlyRate: 800, weeklyRate: 5000, monthlyRate: 18000, annualRate: 96000 },
    secret: SECRET,
    now: new Date('2026-11-14T12:00:00.000Z'),
  })
  assert('snapshot nightly quote ok', snap.ok)
  if (snap.ok) {
    assert('category rate used not room override', snap.quote.nightlyRate === 800)
    assert('nightly subtotal 2400', snap.quote.accommodationSubtotal === 2400)
    assert('inventoryHeld false', snap.quote.inventoryHeld === false)
    console.log(`CANONICAL ${websiteStayQuoteCanonical({
      propertyId: snap.quote.propertyId,
      hotelId: snap.quote.hotelId,
      categoryId: snap.quote.categoryId,
      checkIn: snap.quote.checkIn,
      checkOut: snap.quote.checkOut,
      quantity: snap.quote.quantity,
      rateType: snap.quote.rateType,
      nightlyRate: snap.quote.nightlyRate,
      weeklyRate: snap.quote.weeklyRate,
      monthlyRate: snap.quote.monthlyRate,
      annualRate: snap.quote.annualRate,
      accommodationSubtotal: snap.quote.accommodationSubtotal,
      currency: 'GHS',
    })}`)
    console.log(`FINGERPRINT ${snap.quote.fingerprint}`)
    console.log(`QUOTE_JSON ${JSON.stringify(snap.quote)}`)
  }

  {
    const probe = await admin
      .from('website_listing_maps')
      .select('hotel_id, room_category_id, is_active')
      .eq('website_property_id', PROP)
      .maybeSingle()
    console.log(`MAP_PROBE ${JSON.stringify(probe)}`)
  }
  const weekly = await quoteWebsiteStay(admin, {
    propertyId: PROP,
    checkIn: '2028-06-01',
    checkOut: '2028-06-08',
  })
  assert('db weekly quote ok', weekly.ok, weekly.ok ? String(weekly.quote.accommodationSubtotal) : `${weekly.code}:${weekly.error}`)
  if (weekly.ok) {
    assert('weekly type', weekly.quote.rateType === 'weekly')
    assert('weekly total 5000', weekly.quote.accommodationSubtotal === 5000)
  }

  const monthly = await quoteWebsiteStay(admin, {
    propertyId: PROP,
    checkIn: '2028-06-01',
    checkOut: '2028-07-01',
  })
  assert('db monthly quote ok', monthly.ok && monthly.ok && monthly.quote.rateType === 'monthly' && monthly.quote.accommodationSubtotal === 18000)

  const missing = await quoteWebsiteStay(admin, {
    propertyId: PROP_ZERO,
    checkIn: '2028-06-01',
    checkOut: '2028-06-04',
  })
  assert('missing nightly fails', !missing.ok && missing.code === 'MISSING_PRICE', missing.code)

  // Guest journey
  const stayIn = '2028-09-01'
  const stayOut = '2028-09-04'
  const quoted = await quoteWebsiteStay(admin, { propertyId: PROP, checkIn: stayIn, checkOut: stayOut })
  assert('journey quote ok', quoted.ok, quoted.ok ? '' : quoted.error)
  if (!quoted.ok) throw new Error('stop')

  console.log(`JOURNEY_QUOTE ${JSON.stringify(quoted.quote)}`)

  const enquiryId = randomUUID()
  const acceptedQuote = {
    hotelId: HOTEL,
    categoryId: CAT,
    checkIn: stayIn,
    checkOut: stayOut,
    quantity: 1 as const,
    rateType: quoted.quote.rateType,
    nightlyRate: quoted.quote.nightlyRate,
    weeklyRate: quoted.quote.weeklyRate,
    monthlyRate: quoted.quote.monthlyRate,
    annualRate: quoted.quote.annualRate,
    accommodationSubtotal: quoted.quote.accommodationSubtotal,
    fingerprint: quoted.quote.fingerprint,
    expiresAt: quoted.quote.expiresAt,
  }

  const ingested = await ingestWebsiteEnquiry(admin, {
    enquiryId,
    propertyId: PROP,
    checkIn: stayIn,
    checkOut: stayOut,
    guests: 1,
    fullName: 'CP-A05.28 Guest',
    email: 'cpa0528@example.test',
    phone: '+233200000028',
    notes: 'isolated e2e',
    acceptedQuote,
  })
  assert('ingest ok', ingested.ok, ingested.ok ? ingested.reservationId : `${ingested.code}:${ingested.error}`)
  if (ingested.ok) {
    const snapRow = psql(
      `select rate_type||'|'||total_amount::text||'|'||nightly_rate::text||'|'||status from reservations where id='${ingested.reservationId}'`,
    )
    const [rateType, total, nightly, status] = snapRow.split('|')
    assert('reservation rate_type matches quote', rateType === quoted.quote.rateType, snapRow)
    assert('reservation total matches quote', Number(total) === quoted.quote.accommodationSubtotal, snapRow)
    assert('reservation nightly is category', Number(nightly) === 800, snapRow)
    assert('inquiry status', status === 'inquiry', snapRow)
    console.log(`RESERVATION_ID ${ingested.reservationId}`)
    console.log(`ENQUIRY_ID ${enquiryId}`)

    const confirmed = await confirmWebsiteEnquiry(admin, enquiryId)
    assert('confirm ok', confirmed.ok, confirmed.ok ? String(confirmed.status) : `${confirmed.code}:${confirmed.error}`)
    const after = psql(
      `select status||'|'||coalesce(room_id::text,'')||'|'||total_amount::text from reservations where website_enquiry_id='${enquiryId}'`,
    )
    const [st, roomId, tot] = after.split('|')
    assert('confirmed has room', Boolean(roomId), after)
    assert('confirmed total unchanged', Number(tot) === quoted.quote.accommodationSubtotal, after)
    assert('confirmed-ish status', ['confirmed', 'provisional', 'pre_arrival'].includes(st), after)
  }

  const dup = await ingestWebsiteEnquiry(admin, {
    enquiryId,
    propertyId: PROP,
    checkIn: stayIn,
    checkOut: stayOut,
    guests: 1,
    fullName: 'CP-A05.28 Guest',
    email: 'cpa0528@example.test',
    phone: '+233200000028',
    acceptedQuote,
  })
  assert('duplicate ingest reused', dup.ok && dup.reused === true, JSON.stringify(dup))

  // Annual
  const annualIn = '2028-06-01'
  const annualOut = annualBillingPeriodEnd(annualIn)
  assert('annual end', annualOut === '2029-06-01', annualOut)
  assert('feb29->feb28', annualBillingPeriodEnd('2028-02-29') === '2029-02-28')

  const annualInferred = await quoteWebsiteStay(admin, {
    propertyId: PROP,
    checkIn: annualIn,
    checkOut: annualOut,
  })
  assert(
    'exact-year dates alone do not auto-select annual',
    annualInferred.ok && annualInferred.quote.rateType !== 'annual',
    annualInferred.ok ? annualInferred.quote.rateType : annualInferred.code,
  )
  const annualQ = await quoteWebsiteStay(admin, {
    propertyId: PROP,
    checkIn: annualIn,
    checkOut: annualOut,
    rateType: 'annual',
  })
  assert('annual quote ok', annualQ.ok, annualQ.ok ? '' : `${annualQ.code}:${annualQ.error}`)
  if (annualQ.ok) {
    assert('annual type', annualQ.quote.rateType === 'annual')
    assert('annual amount 96000', annualQ.quote.accommodationSubtotal === 96000)
    assert('not nightly*nights', annualQ.quote.accommodationSubtotal !== 800 * annualQ.quote.nights)
    console.log(`ANNUAL_QUOTE ${JSON.stringify(annualQ.quote)}`)

    const annualEnquiryId = randomUUID()
    const annualIngest = await ingestWebsiteEnquiry(admin, {
      enquiryId: annualEnquiryId,
      propertyId: PROP,
      checkIn: annualIn,
      checkOut: annualOut,
      guests: 1,
      fullName: 'Annual Guest',
      email: 'annual@example.test',
      phone: '+233200000029',
      acceptedQuote: {
        hotelId: HOTEL,
        categoryId: CAT,
        checkIn: annualIn,
        checkOut: annualOut,
        quantity: 1,
        rateType: 'annual',
        nightlyRate: annualQ.quote.nightlyRate,
        weeklyRate: annualQ.quote.weeklyRate,
        monthlyRate: annualQ.quote.monthlyRate,
        annualRate: annualQ.quote.annualRate,
        accommodationSubtotal: annualQ.quote.accommodationSubtotal,
        fingerprint: annualQ.quote.fingerprint,
        expiresAt: annualQ.quote.expiresAt,
      },
    })
    assert('annual ingest ok', annualIngest.ok, annualIngest.ok ? '' : `${annualIngest.code}:${annualIngest.error}`)
    if (annualIngest.ok) {
      const a = psql(
        `select rate_type||'|'||total_amount::text||'|'||coalesce(annual_rate::text,'') from reservations where id='${annualIngest.reservationId}'`,
      )
      const [aType, aTotal, aAnnual] = a.split('|')
      assert(
        'annual reservation snapshot',
        aType === 'annual' && Number(aTotal) === 96000 && Number(aAnnual) === 96000,
        a,
      )
    }
  }

  const longStay = await quoteWebsiteStay(admin, {
    propertyId: PROP,
    checkIn: '2028-06-01',
    checkOut: '2029-05-31',
  })
  assert('long non-anniversary not annual', longStay.ok && longStay.quote.rateType !== 'annual', longStay.ok ? longStay.quote.rateType : longStay.code)

  const noAnnual = await quoteWebsiteStay(admin, {
    propertyId: PROP_NO_ANNUAL,
    checkIn: annualIn,
    checkOut: annualOut,
  })
  assert(
    'no-annual category not annual',
    !noAnnual.ok || noAnnual.quote.rateType !== 'annual',
    noAnnual.ok ? noAnnual.quote.rateType : noAnnual.code,
  )

  let annualForceFailed = false
  try {
    calculateStayTotal('annual', '2028-06-01', '2028-12-01', 800, 18000, 5000, 96000)
  } catch (e) {
    annualForceFailed = e instanceof AnnualBillingPeriodError
  }
  assert('invalid annual duration rejected', annualForceFailed)

  // Concurrency exclusion
  const r1 = randomUUID()
  const r2 = randomUUID()
  psql(`insert into guests (id, hotel_id, name, email) values ('${r1}', '${HOTEL}', 'Race A', 'a@test'), ('${r2}', '${HOTEL}', 'Race B', 'b@test')`)
  psql(`insert into reservations (id, hotel_id, room_id, guest_id, guest_name, check_in, check_out, status, channel, nightly_rate, total_amount, rate_type)
    values ('${r1}', '${HOTEL}', '${ROOM2}', '${r1}', 'Race A', '2028-10-01', '2028-10-05', 'confirmed', 'direct', 800, 3200, 'nightly')`)
  let conflict = false
  try {
    psql(`insert into reservations (id, hotel_id, room_id, guest_id, guest_name, check_in, check_out, status, channel, nightly_rate, total_amount, rate_type)
      values ('${r2}', '${HOTEL}', '${ROOM2}', '${r2}', 'Race B', '2028-10-02', '2028-10-06', 'confirmed', 'direct', 800, 3200, 'nightly')`)
  } catch (e) {
    conflict = /exclusion|overlap|conflict|reservations_no_double_booking/i.test(String(e))
  }
  assert('double booking prevented', conflict)

  // Unavailability between enquiry and confirm
  const unavailEnquiry = randomUUID()
  const uQuote = await quoteWebsiteStay(admin, { propertyId: PROP, checkIn: '2028-11-01', checkOut: '2028-11-04' })
  assert('unavail pre-quote ok', uQuote.ok)
  if (uQuote.ok) {
    const uIngest = await ingestWebsiteEnquiry(admin, {
      enquiryId: unavailEnquiry,
      propertyId: PROP,
      checkIn: '2028-11-01',
      checkOut: '2028-11-04',
      guests: 1,
      fullName: 'Unavail Guest',
      email: 'u@example.test',
      phone: '+233200000030',
      acceptedQuote: {
        hotelId: HOTEL,
        categoryId: CAT,
        checkIn: '2028-11-01',
        checkOut: '2028-11-04',
        quantity: 1,
        rateType: uQuote.quote.rateType,
        nightlyRate: uQuote.quote.nightlyRate,
        weeklyRate: uQuote.quote.weeklyRate,
        monthlyRate: uQuote.quote.monthlyRate,
        annualRate: uQuote.quote.annualRate,
        accommodationSubtotal: uQuote.quote.accommodationSubtotal,
        fingerprint: uQuote.quote.fingerprint,
        expiresAt: uQuote.quote.expiresAt,
      },
    })
    assert('unavail ingest ok', uIngest.ok, uIngest.ok ? '' : uIngest.error)
    psql(`update rooms set status='maintenance' where category_id='${CAT}'`)
    const uConfirm = await confirmWebsiteEnquiry(admin, unavailEnquiry)
    assert('confirm fails when rooms offline', !uConfirm.ok, uConfirm.ok ? 'unexpected ok' : `${uConfirm.code}`)
    psql(`update rooms set status='available' where category_id='${CAT}'`)
  }

  // Security
  assert(
    'bad bearer rejected',
    authorizeWebsiteSync(new Request('http://pms.test/api/website/quotes', { headers: { authorization: 'Bearer nope' } })) === false,
  )
  assert(
    'good bearer accepted',
    authorizeWebsiteSync(new Request('http://pms.test/api/website/quotes', { headers: { authorization: `Bearer ${SECRET}` } })) === true,
  )

  const cross = await ingestWebsiteEnquiry(admin, {
    enquiryId: randomUUID(),
    propertyId: PROP,
    checkIn: stayIn,
    checkOut: stayOut,
    guests: 1,
    fullName: 'Cross',
    email: 'cross@example.test',
    phone: '+233200000031',
    acceptedQuote: { ...acceptedQuote, hotelId: 'a1120893-b39b-4efb-a01b-e1e41c9f5389' },
  })
  assert('cross-hotel accepted quote rejected', !cross.ok, cross.ok ? 'accepted' : cross.code)

  const tampered = await ingestWebsiteEnquiry(admin, {
    enquiryId: randomUUID(),
    propertyId: PROP,
    checkIn: stayIn,
    checkOut: stayOut,
    guests: 1,
    fullName: 'Tamper',
    email: 'tamper@example.test',
    phone: '+233200000032',
    acceptedQuote: { ...acceptedQuote, fingerprint: '0'.repeat(64) },
  })
  assert('tampered fingerprint rejected', !tampered.ok, tampered.code)

  assert('no resend key', !process.env.RESEND_API_KEY)

  const artifactPath = process.env.CP_A05_28_PMS_ARTIFACT || '/tmp/cp-a05-28-pms-artifact.json'
  writeFileSync(
    artifactPath,
    JSON.stringify(
      {
        journeyQuote: quoted.quote,
        annualQuote: annualQ.ok ? annualQ.quote : null,
        enquiryId,
        reservationId: ingested.ok ? ingested.reservationId : null,
        canonical: websiteStayQuoteCanonical({
          propertyId: quoted.quote.propertyId,
          hotelId: quoted.quote.hotelId,
          categoryId: quoted.quote.categoryId,
          checkIn: quoted.quote.checkIn,
          checkOut: quoted.quote.checkOut,
          quantity: quoted.quote.quantity,
          rateType: quoted.quote.rateType,
          nightlyRate: quoted.quote.nightlyRate,
          weeklyRate: quoted.quote.weeklyRate,
          monthlyRate: quoted.quote.monthlyRate,
          annualRate: quoted.quote.annualRate,
          accommodationSubtotal: quoted.quote.accommodationSubtotal,
          currency: 'GHS',
        }),
      },
      null,
      2,
    ),
  )
  console.log(`ARTIFACT ${artifactPath}`)

  const failed = results.filter((r) => !r.ok)
  console.log(`\nPMS summary ${results.length - failed.length}/${results.length} passed`)
  if (failed.length) {
    for (const f of failed) console.error(` - ${f.name}: ${f.detail}`)
    process.exit(1)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
