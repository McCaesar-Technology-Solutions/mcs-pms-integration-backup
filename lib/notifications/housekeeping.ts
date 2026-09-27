import { renderPhoneOnlySms } from '@/lib/notifications/catalog'
import { notifyPhones } from '@/lib/notifications/send'
import { phoneNotifyOpts } from '@/lib/notifications/phone-notify'
import { smsTruncate } from '@/lib/notifications/sms-format'
import type { HousekeepingTaskType } from '@/types'

const TASK_LABELS: Record<HousekeepingTaskType, string> = {
  clean: 'Clean',
  inspect: 'Inspect',
  maintenance: 'Maintenance',
  restock: 'Restock',
}

async function assigneePhone(userId: string): Promise<string | null> {
  const { createAdminClient } = await import('@/lib/supabase/admin')
  const admin = createAdminClient()
  const { data } = await admin.from('profiles').select('phone').eq('id', userId).maybeSingle()
  return data?.phone?.trim() ?? null
}

/** Housekeeping or maintenance task assigned — alert assignee (technician/staff). */
export async function notifyHousekeepingTaskAssigned(taskId: string): Promise<void> {
  const { createAdminClient } = await import('@/lib/supabase/admin')
  const admin = createAdminClient()
  const { data: task } = await admin
    .from('housekeeping_tasks')
    .select('hotel_id, task_type, priority, notes, assigned_to, rooms(number)')
    .eq('id', taskId)
    .maybeSingle()

  if (!task?.assigned_to) return

  const phone = await assigneePhone(task.assigned_to)
  if (!phone) return

  const room = task.rooms as { number?: string } | null
  const roomLine = room?.number ? `Room ${room.number}` : 'No room'
  const label = TASK_LABELS[task.task_type as HousekeepingTaskType] ?? task.task_type
  const note = task.notes ? smsTruncate(task.notes, 160) : null

  const body = renderPhoneOnlySms('housekeeping_assigned', {
    ref: roomLine,
    label,
    priority: task.priority,
    roomLine,
    detail: note,
  })

  await notifyPhones([phone], body, phoneNotifyOpts('housekeeping_assigned', { hotelId: task.hotel_id }))
}

/** Clean task marked done — room is available to sell again. */
export async function notifyHousekeepingCleanCompleted(input: {
  taskId: string
  hotelId: string
  roomId: string | null
  priority: string
  completedByName: string
  inspectTaskId?: string
}): Promise<void> {
  const { createAdminClient } = await import('@/lib/supabase/admin')
  const { dispatchNotification } = await import('@/lib/notifications/dispatch')
  const admin = createAdminClient()

  let roomNumber: string | null = null
  if (input.roomId) {
    const { data: room } = await admin.from('rooms').select('number').eq('id', input.roomId).maybeSingle()
    roomNumber = room?.number ?? null
  }

  await dispatchNotification({
    event: 'housekeeping_clean_done',
    hotelId: input.hotelId,
    entityId: input.taskId,
    payload: {
      roomNumber,
      completedByName: input.completedByName,
    },
  })
}
