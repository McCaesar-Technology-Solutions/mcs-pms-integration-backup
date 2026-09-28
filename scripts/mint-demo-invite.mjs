#!/usr/bin/env node
/**
 * Print a Roomtral demo invite link.
 * Usage: npm run demo:invite -- --days 14
 * Requires DEMO_INVITE_SECRET (16+ characters). Loads .env.local when present.
 */
import { existsSync, readFileSync } from 'node:fs'
import { mintDemoInvite } from '../lib/demo/invite-core.mjs'

function loadEnvFile(path) {
  if (!existsSync(path)) return
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq <= 0) continue
    const key = trimmed.slice(0, eq).trim()
    let value = trimmed.slice(eq + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    if (process.env[key] === undefined) process.env[key] = value
  }
}

loadEnvFile('.env.local')
loadEnvFile('.env')

const daysFlag = process.argv.indexOf('--days')
const days = daysFlag >= 0 ? Number(process.argv[daysFlag + 1]) : 14
const secret = process.env.DEMO_INVITE_SECRET ?? ''
const origin = process.env.NEXT_PUBLIC_APP_URL || 'https://roomstral-demo.vercel.app'

const { token, days: span, exp } = await mintDemoInvite(secret, days)
const url = new URL('/invite', origin.replace(/\/$/, ''))
url.searchParams.set('t', token)
const until = new Date(exp * 1000).toISOString().slice(0, 10)

console.log(`Invite link (${span} days, through ${until}):`)
console.log(url.toString())
