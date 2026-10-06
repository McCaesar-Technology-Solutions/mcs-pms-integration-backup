const secret = process.argv[2] ?? ''
const days = Number(process.argv[3] ?? 1)
if (secret.trim().length < 16) {
  console.error('Pass the full DEMO_INVITE_SECRET, then the number of days.')
  process.exit(1)
}
const span = Math.min(90, Math.max(1, Math.floor(days)))
const exp = Math.floor(Date.now() / 1000) + span * 86400
const body = Buffer.from(JSON.stringify({ v: 1, exp })).toString('base64url')
const key = await crypto.subtle.importKey(
  'raw',
  new TextEncoder().encode(secret.trim()),
  { name: 'HMAC', hash: 'SHA-256' },
  false,
  ['sign'],
)
const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body))
const sig = Buffer.from(mac).toString('base64url')
const until = new Date(exp * 1000).toISOString().slice(0, 10)
console.log(`Invite link (${span} day(s), through ${until}):`)
console.log(`https://roomstral-demo.vercel.app/invite?t=${body}.${sig}`)