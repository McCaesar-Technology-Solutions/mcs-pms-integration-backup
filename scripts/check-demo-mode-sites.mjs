#!/usr/bin/env node
/**
 * isDemoMode / NEXT_PUBLIC_DEMO_MODE may only appear in factories, session, and chrome (ADR 0007).
 * Loaders use lib/demo/read.ts (`demoRead`) instead.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const SCAN = /\bisDemoMode\b|NEXT_PUBLIC_DEMO_MODE/

const SKIP_DIR = new Set([
  'node_modules',
  '.git',
  '.next',
  'dist',
  'coverage',
  'desktop',
  'services',
])

function isAllowed(rel) {
  if (rel.startsWith('lib/demo/')) return true
  if (rel.startsWith('components/demo/')) return true
  if (rel.startsWith('components/brand/')) return true
  if (rel.startsWith('components/errors/')) return true
  if (rel.startsWith('tests/')) return true
  if (rel.startsWith('lib/supabase/')) return true
  if (rel === 'lib/auth/paths.ts') return true
  if (rel === 'lib/brand/product.ts') return true
  if (rel === 'lib/property-context.tsx') return true
  if (rel === 'lib/monitoring/sentry-init-options.ts') return true
  if (rel === 'lib/monitoring/sentry.ts') return true
  if (rel === 'components/pwa/service-worker-register.tsx') return true
  if (rel === 'lib/pwa/desktop-install.ts') return true
  if (rel === 'app/actions/demo.ts') return true
  if (rel === 'app/actions/auth.ts') return true
  if (rel === 'app/api/ready/route.ts') return true
  if (rel === 'app/layout.tsx') return true
  if (rel === 'app/manifest.ts') return true
  if (rel === 'app/global-error.tsx') return true
  if (rel === 'scripts/check-demo-mode-sites.mjs') return true
  return false
}

function isForbidden(rel) {
  if (rel.startsWith('app/(owner)/') && rel.includes('/page.')) return true
  if (rel.startsWith('app/(manager)/') && rel.includes('/page.')) return true
  if (rel.startsWith('app/(receptionist)/') && rel.includes('/page.')) return true
  if (rel.startsWith('app/(technician)/') && rel.includes('/page.')) return true
  if (rel.startsWith('app/(guest)/') && rel.includes('/page.')) return true
  if (rel.startsWith('components/dashboard/')) return true
  if (rel.startsWith('lib/data/')) return true
  return false
}

function walk(dir, acc) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIR.has(name)) continue
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) {
      walk(full, acc)
      continue
    }
    if (!/\.(ts|tsx|js|mjs)$/.test(name)) continue
    acc.push(full)
  }
}

const files = []
walk(root, files)

const hits = { allowed: [], forbidden: [], unknown: [] }

for (const full of files) {
  const rel = relative(root, full).split('\\').join('/')
  const text = readFileSync(full, 'utf8')
  if (!SCAN.test(text)) continue

  const row = { rel, lines: [] }
  text.split('\n').forEach((line, i) => {
    if (SCAN.test(line)) row.lines.push(i + 1)
  })

  if (isAllowed(rel)) hits.allowed.push(row)
  else if (isForbidden(rel)) hits.forbidden.push(row)
  else hits.unknown.push(row)
}

function printGroup(title, rows) {
  if (!rows.length) return
  console.log(`\n${title} (${rows.length})`)
  for (const r of rows) {
    console.log(`  ${r.rel}:${r.lines.join(',')}`)
  }
}

printGroup('allowed', hits.allowed)
printGroup('FORBIDDEN', hits.forbidden)
printGroup('unknown', hits.unknown)

if (hits.forbidden.length || hits.unknown.length) {
  console.error(
    '\nFail: isDemoMode/NEXT_PUBLIC_DEMO_MODE outside factories, session, and chrome. Use demoRead() in lib/data/*.',
  )
  process.exit(1)
}

console.log(`\nOK: ${hits.allowed.length} allowed sites.`)
