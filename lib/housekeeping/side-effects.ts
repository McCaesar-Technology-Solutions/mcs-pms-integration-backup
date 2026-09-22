import type { createAdminClient } from '@/lib/supabase/admin'
import type { HousekeepingTaskType, TaskStatus } from '@/types'

type AdminClient = ReturnType<typeof createAdminClient>

export async function applyHousekeepingSideEffects(
  admin: AdminClient,
  input: {
    hotelId: string
    taskId: string
    roomId: string | null
    taskType: HousekeepingTaskType
    newStatus: TaskStatus
    actorId: string
  },
): Promise<{ inspectTaskId?: string }> {
  if (input.newStatus !== 'done' || !input.roomId) return {}

  const now = new Date().toISOString()

  if (input.taskType === 'clean') {
    await admin
      .from('rooms')
      .update({
        status: 'available',
        updated_by: input.actorId,
        updated_at: now,
      })
      .eq('id', input.roomId)
      .eq('hotel_id', input.hotelId)
      .in('status', ['cleaning', 'needs_inspection'])
    return {}
  }

  if (input.taskType === 'inspect') {
    const { data: openClean } = await admin
      .from('housekeeping_tasks')
      .select('id')
      .eq('hotel_id', input.hotelId)
      .eq('room_id', input.roomId)
      .eq('task_type', 'clean')
      .neq('status', 'done')
      .limit(1)
    if (openClean && openClean.length > 0) return {}

    await admin
      .from('rooms')
      .update({
        status: 'available',
        updated_by: input.actorId,
        updated_at: now,
      })
      .eq('id', input.roomId)
      .eq('hotel_id', input.hotelId)
      .in('status', ['cleaning', 'needs_inspection'])
  }

  return {}
}
