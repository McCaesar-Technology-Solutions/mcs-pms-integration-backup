#!/usr/bin/env node
/**
 * Future public policies must call auth_mfa_ok().
 * Migration 094 rewrites policies that already exist. This checks migrations after it.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dir = join(root, 'supabase', 'migrations')

const EXEMPT_POLICIES = new Set(['read_own_profile'])

const gate = readdirSync(dir).find((f) => f.startsWith('094_'))
if (!gate) {
  console.error('Missing migration 094 (MFA session gate).')
  process.exit(1)
}

const gateSql = readFileSync(join(dir, gate), 'utf8')
for (const needle of [
  'auth_mfa_ok()',
  'session_id',
  "p.polname <> 'read_own_profile'",
  "auth.role() = 'service_role'",
  "p.role = 'technician'",
]) {
  if (!gateSql.includes(needle)) {
    console.error(`094 is missing required clause: ${needle}`)
    process.exit(1)
  }
}

const policyRe = /CREATE\s+POLICY\s+("([^"]+)"|([a-zA-Z_][\w]*))/gi
const failures = []

for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
  const number = Number.parseInt(file.slice(0, 3), 10)
  if (!Number.isFinite(number) || number <= 94) continue
  const sql = readFileSync(join(dir, file), 'utf8')
  const statements = sql.split(';')
  for (const statement of statements) {
    policyRe.lastIndex = 0
    const match = policyRe.exec(statement)
    if (!match) continue
    const name = match[2] || match[3]
    if (EXEMPT_POLICIES.has(name)) continue
    if (!statement.includes('auth_mfa_ok()')) {
      failures.push(`${file}: policy ${name} does not call auth_mfa_ok()`)
    }
  }
}

if (failures.length) {
  for (const failure of failures) console.error(failure)
  process.exit(1)
}

console.log('OK: MFA session gate present; later policies call auth_mfa_ok()')
