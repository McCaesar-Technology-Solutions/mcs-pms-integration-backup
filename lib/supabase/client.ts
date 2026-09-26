import { createBrowserClient } from '@supabase/ssr'
import { shouldUseStubBrowserClient } from '@/lib/demo/enabled'
import { createDemoStubClient } from '@/lib/demo/stub-client'
import type { Database } from './types'

export function createClient() {
  if (shouldUseStubBrowserClient()) {
    return createDemoStubClient() as unknown as ReturnType<typeof createBrowserClient<Database>>
  }

  return createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!.trim(),
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!.trim(),
  )
}
