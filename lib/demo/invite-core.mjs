/**
 * Signed demo invite tokens. Web Crypto only so middleware (edge) and Node share one implementation.
 * Token: base64url(JSON { v, exp }).base64url(HMAC-SHA256(secret, body))
 */

const MAX_DAYS = 90
const MIN_SECRET_LENGTH = 16
const MAX_TOKEN_LENGTH = 512

function encodeBase64Url(bytes) {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/g, '')
}

function encodeJson(value) {
  return encodeBase64Url(new TextEncoder().encode(JSON.stringify(value)))
}

function decodeJson(body) {
  const padded = body.replaceAll('-', '+').replaceAll('_', '/')
  const pad = padded.length % 4 === 0 ? '' : '='.repeat(4 - (padded.length % 4))
  const binary = atob(padded + pad)
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
  return JSON.parse(new TextDecoder().decode(bytes))
}

function signaturesMatch(a, b) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

async function signBody(secret, body) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body))
  return encodeBase64Url(new Uint8Array(mac))
}

export function demoInviteSecretOk(secret) {
  return typeof secret === 'string' && secret.trim().length >= MIN_SECRET_LENGTH
}

export async function mintDemoInvite(secret, days, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!demoInviteSecretOk(secret)) {
    throw new Error(`DEMO_INVITE_SECRET must be at least ${MIN_SECRET_LENGTH} characters.`)
  }
  const span = Number(days)
  if (!Number.isFinite(span)) throw new Error('Days must be a number.')
  const clamped = Math.min(MAX_DAYS, Math.max(1, Math.floor(span)))
  const exp = nowSeconds + clamped * 86_400
  const body = encodeJson({ v: 1, exp })
  const sig = await signBody(secret.trim(), body)
  return { token: `${body}.${sig}`, exp, days: clamped }
}

export async function verifyDemoInvite(token, secret, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!demoInviteSecretOk(secret)) return { ok: false, reason: 'invalid' }
  if (typeof token !== 'string' || token.length < 20 || token.length > MAX_TOKEN_LENGTH) {
    return { ok: false, reason: 'invalid' }
  }
  const dot = token.indexOf('.')
  if (dot <= 0 || token.indexOf('.', dot + 1) !== -1) return { ok: false, reason: 'invalid' }
  const body = token.slice(0, dot)
  const sig = token.slice(dot + 1)
  const expected = await signBody(secret.trim(), body)
  if (!signaturesMatch(sig, expected)) return { ok: false, reason: 'invalid' }
  try {
    const payload = decodeJson(body)
    if (!payload || payload.v !== 1 || typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) {
      return { ok: false, reason: 'invalid' }
    }
    if (payload.exp <= nowSeconds) return { ok: false, reason: 'expired' }
    return { ok: true, maxAge: payload.exp - nowSeconds }
  } catch {
    return { ok: false, reason: 'invalid' }
  }
}
