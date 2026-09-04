import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { isDemoMode } from '@/lib/demo/enabled'
import { createDemoStubClient } from '@/lib/demo/stub-client'
import type { Database } from './types'

export async function createClient() {
  if (isDemoMode()) {
    return createDemoStubClient() as unknown as ReturnType<
      typeof createServerClient<Database>
    >
  }

  const cookieStore = await cookies()

  return createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (cookiesToSet) => {
          try {
            cookiesToSet.forEach(({ name, value, options }) => {
              cookieStore.set(name, value, options)
            })
          } catch {
            // Called from a Server Component render, where cookies cannot be
            // written. Safe to ignore: the middleware refreshes the session.
          }
        },
      },
    },
  )
}
