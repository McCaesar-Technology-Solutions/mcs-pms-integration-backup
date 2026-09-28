import { createClient } from '@/lib/supabase/server'
import type { Complaint } from '@/types'
import { demoRead, isDemoHit } from '@/lib/demo/read'
import { getDemoComplaints } from '@/lib/demo/page-data'

import { clampLimit } from '@/lib/data/pagination'

export async function fetchHotelComplaints(limit?: number): Promise<Complaint[]> {
  {
    const demo = demoRead(() => getDemoComplaints(limit))
    if (isDemoHit(demo)) return demo
  }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('complaints')
    .select('*, rooms(number, profile_image_path), guests(name, phone, profile_image_path, do_not_disturb), assignee:profiles!complaints_assigned_to_fkey(id, name, phone, specialty)')
    .order('submitted_at', { ascending: false })
    .limit(clampLimit(limit))

  if (error) return []
  return (data ?? []) as unknown as Complaint[]
}
