'use server'

import { demoWriteBlocked } from '@/lib/demo/command'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireVerifiedStaff } from '@/lib/auth/staff-session'
import { createAdminClient } from '@/lib/supabase/admin'
import { notifyOpsCalendarEventCreated } from '@/lib/notifications/ops-calendar'
import { runNotifyTask } from '@/lib/notifications/notify-task'

export type OpsCalendarActionResult<T = void> =
  | { success: true; data?: T }
  | { success: false; error: string }

const eventSchema = z.object({
  title: z.string().min(1).max(120),
  category: z.enum(['training', 'meeting', 'guest_service', 'maintenance', 'event', 'general']),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime().optional(),
  allDay: z.boolean().optional(),
  roomId: z.string().uuid().optional(),
  notes: z.string().max(500).optional(),
  notifyTeam: z.boolean().optional(),
})

async function requireOpsStaff() {
  const result = await requireVerifiedStaff({ roles: ['owner', 'manager', 'receptionist'] })
  if (!result.ok) return null
  if (!result.profile.hotel_id) return null
  return result.profile
}

function revalidateCalendar() {
  revalidatePath('/owner/dashboard')
  revalidatePath('/manager/dashboard')
  revalidatePath('/receptionist/dashboard')
  revalidatePath('/owner/messages')
  revalidatePath('/manager/messages')
  revalidatePath('/receptionist/messages')
  revalidatePath('/technician/messages')
}

export async function createOpsCalendarEvent(
  input: z.infer<typeof eventSchema>,
): Promise<OpsCalendarActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = eventSchema.safeParse(input)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid event.' }
  }

  const profile = await requireOpsStaff()
  if (!profile) return { success: false, error: 'Not authorized.' }

  const admin = createAdminClient()
  const notifyTeam = parsed.data.notifyTeam ?? true

  const { data: created, error } = await admin
    .from('ops_calendar_events')
    .insert({
      hotel_id: profile.hotel_id!,
      title: parsed.data.title.trim(),
      category: parsed.data.category,
      starts_at: parsed.data.startsAt,
      ends_at: parsed.data.endsAt ?? null,
      all_day: parsed.data.allDay ?? false,
      room_id: parsed.data.roomId ?? null,
      notes: parsed.data.notes?.trim() || null,
      created_by: profile.id,
    })
    .select('id, rooms(number)')
    .single()

  if (error || !created) return { success: false, error: error?.message ?? 'Could not save event.' }

  const roomNumber = (created.rooms as { number?: string } | null)?.number ?? null

  void runNotifyTask(
    notifyOpsCalendarEventCreated({
      hotelId: profile.hotel_id!,
      authorId: profile.id,
      authorName: profile.name ?? 'Staff',
      title: parsed.data.title.trim(),
      category: parsed.data.category,
      startsAt: parsed.data.startsAt,
      allDay: parsed.data.allDay ?? false,
      roomNumber,
      notes: parsed.data.notes?.trim() || null,
      notifyTeam,
    }),
    {
      templateKey: 'ops_calendar_event',
      hotelId: profile.hotel_id!,
    },
  )

  revalidateCalendar()
  return { success: true }
}

export async function deleteOpsCalendarEvent(id: string): Promise<OpsCalendarActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const profile = await requireOpsStaff()
  if (!profile) return { success: false, error: 'Not authorized.' }

  const admin = createAdminClient()
  const { error } = await admin
    .from('ops_calendar_events')
    .delete()
    .eq('id', id)
    .eq('hotel_id', profile.hotel_id!)

  if (error) return { success: false, error: error.message }
  revalidateCalendar()
  return { success: true }
}
