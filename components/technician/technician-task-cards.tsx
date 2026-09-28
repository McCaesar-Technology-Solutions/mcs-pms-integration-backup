'use client'

import { useCallback, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import {
  CheckCircle,
  Play,
  Sparkles,
  Search,
  Wrench,
  Package,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import {
  claimHousekeepingTask,
  setHousekeepingTaskStatus,
} from '@/app/actions/housekeeping'
import { useRealtimeRefresh } from '@/components/realtime/realtime-refresh-context'
import { DataEmptyState } from '@/components/dashboard/data-empty-state'
import type { HousekeepingTaskView } from '@/lib/housekeeping/task-view'
import type { HousekeepingTaskType, TaskStatus } from '@/types'

const TASK_TYPE_CONFIG: Record<HousekeepingTaskType, { label: string; icon: LucideIcon }> = {
  clean: { label: 'Clean', icon: Sparkles },
  inspect: { label: 'Inspect', icon: Search },
  maintenance: { label: 'Maintenance', icon: Wrench },
  restock: { label: 'Restock', icon: Package },
}

const STATUS_LABEL: Record<TaskStatus, string> = {
  todo: 'To do',
  in_progress: 'In progress',
  done: 'Done',
}

function formatDueDate(dateStr: string) {
  return new Date(dateStr + 'T12:00:00').toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  })
}

function runAction(
  startTransition: ReturnType<typeof useTransition>[1],
  router: ReturnType<typeof useRouter>,
  action: () => Promise<{ success: boolean; error?: string }>,
  successMessage = 'Task updated',
) {
  startTransition(async () => {
    const result = await action()
    if (result.success) {
      toast.success(successMessage)
      router.refresh()
    } else {
      toast.error(result.error ?? 'Update failed')
    }
  })
}

function TaskCard({
  task,
  isPending,
  highlighted,
  onStart,
  onComplete,
}: {
  task: HousekeepingTaskView
  isPending: boolean
  highlighted?: boolean
  onStart: () => void
  onComplete: () => void
}) {
  const typeConfig = TASK_TYPE_CONFIG[task.taskType]
  const TaskIcon = typeConfig.icon

  return (
    <article
      id={`hk-task-${task.id}`}
      className={`technician-job-card technician-job-card--row ${task.isOverdue ? 'technician-job-card--alert' : ''} ${highlighted ? 'hk-task--highlight' : ''}`}
    >
      <div className="technician-job-card__row-btn pointer-events-none">
        <div className="technician-job-card__icon">
          <TaskIcon className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate text-sm font-semibold">
              {task.roomNumber ? `Room ${task.roomNumber}` : 'No room'}
            </p>
            <span className={`technician-pill ${priorityPillClass(task.priority)}`}>{task.priority}</span>
          </div>
          <p className="mt-0.5 text-xs text-[var(--tech-fg-muted)]">{typeConfig.label}</p>
          {task.dueDate && (
            <p className="mt-0.5 text-xs text-[var(--tech-fg-subtle)]">
              Due {formatDueDate(task.dueDate)}
              {task.isOverdue && <span className="font-semibold text-red-600"> · Overdue</span>}
            </p>
          )}
        </div>
        <span className={`technician-pill ${statusPillForHousekeeping(task.status)}`}>
          {STATUS_LABEL[task.status]}
        </span>
      </div>
      {task.notes && (
        <p className="px-3 pb-2 text-xs leading-relaxed text-[var(--tech-fg-muted)]">{task.notes}</p>
      )}
      {task.status !== 'done' && (
        <div className="technician-job-card__actions">
          {task.status === 'todo' && (
            <button
              type="button"
              onClick={onStart}
              disabled={isPending}
              className="technician-btn technician-btn--primary flex-1"
            >
              <Play className="h-4 w-4" />
              Start job
            </button>
          )}
          {task.status === 'in_progress' && (
            <button
              type="button"
              onClick={onComplete}
              disabled={isPending}
              className="technician-btn technician-btn--accent flex-1"
            >
              <CheckCircle className="h-4 w-4" />
              Mark complete
            </button>
          )}
        </div>
      )}
    </article>
  )
}

function statusPillForHousekeeping(status: TaskStatus) {
  switch (status) {
    case 'todo':
      return 'technician-pill--status-waiting'
    case 'in_progress':
      return 'technician-pill--status-active'
    default:
      return 'technician-pill--status-done'
  }
}

function priorityPillClass(priority: string) {
  switch (priority) {
    case 'urgent':
      return 'technician-pill--priority-urgent'
    case 'high':
      return 'technician-pill--priority-high'
    case 'low':
      return 'technician-pill--priority-low'
    default:
      return 'technician-pill--priority-medium'
  }
}

function ClaimCard({
  task,
  isPending,
  highlighted,
  onClaim,
}: {
  task: HousekeepingTaskView
  isPending: boolean
  highlighted?: boolean
  onClaim: () => void
}) {
  const typeConfig = TASK_TYPE_CONFIG[task.taskType]
  const TaskIcon = typeConfig.icon

  return (
    <article
      id={`hk-task-${task.id}`}
      className={`technician-job-card technician-job-card--row technician-job-card--claim ${highlighted ? 'hk-task--highlight' : ''}`}
    >
      <div className="technician-job-card__row-btn pointer-events-none">
        <div className="technician-job-card__icon">
          <TaskIcon className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate text-sm font-semibold">
              {task.roomNumber ? `Room ${task.roomNumber}` : 'No room'}
            </p>
            <span className={`technician-pill ${priorityPillClass(task.priority)}`}>{task.priority}</span>
          </div>
          <p className="mt-0.5 text-xs text-[var(--tech-fg-muted)]">{typeConfig.label}</p>
        </div>
        <span className="technician-pill technician-pill--status-waiting">Open</span>
      </div>
      {task.notes && (
        <p className="px-3 pb-2 text-xs leading-relaxed text-[var(--tech-fg-muted)]">{task.notes}</p>
      )}
      <button
        type="button"
        onClick={onClaim}
        disabled={isPending}
        className="technician-btn technician-btn--ghost mx-3 mb-2 w-[calc(100%-1.5rem)]"
      >
        Claim & start
      </button>
    </article>
  )
}

interface TechnicianTaskCardsProps {
  assignedTasks: HousekeepingTaskView[]
  unassignedTasks?: HousekeepingTaskView[]
  highlightTaskId?: string
}

export function TechnicianTaskCards({
  assignedTasks,
  unassignedTasks = [],
  highlightTaskId,
}: TechnicianTaskCardsProps) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()

  const refreshFromRealtime = useCallback(() => {
    router.refresh()
  }, [router])

  useRealtimeRefresh('housekeeping', refreshFromRealtime)

  const openAssigned = assignedTasks.filter((t) => t.status !== 'done')
  const doneToday = assignedTasks.filter((t) => t.status === 'done').slice(0, 5)

  if (openAssigned.length === 0 && unassignedTasks.length === 0) {
    return <DataEmptyState message="No housekeeping tasks right now." />
  }

  const run = (action: () => Promise<{ success: boolean; error?: string }>, msg?: string) =>
    runAction(startTransition, router, action, msg)

  return (
    <div className="technician-job-list technician-job-list--compact">
      {openAssigned.length > 0 && (
        <section className="space-y-2">
          <h3 className="technician-list-label">My jobs ({openAssigned.length})</h3>
          <div className="space-y-2">
            {openAssigned.map((task) => (
              <TaskCard
                key={task.id}
                task={task}
                highlighted={highlightTaskId === task.id}
                isPending={isPending}
                onStart={() =>
                  run(() => setHousekeepingTaskStatus(task.id, 'in_progress'), 'Job started')
                }
                onComplete={() =>
                  run(
                    () => setHousekeepingTaskStatus(task.id, 'done'),
                    task.taskType === 'clean'
                      ? 'Clean complete — sent for inspection'
                      : 'Task complete',
                  )
                }
              />
            ))}
          </div>
        </section>
      )}

      {unassignedTasks.length > 0 && (
        <section className="space-y-2">
          <h3 className="technician-list-label">Available to claim ({unassignedTasks.length})</h3>
          <div className="space-y-2">
            {unassignedTasks.map((task) => (
              <ClaimCard
                key={task.id}
                task={task}
                highlighted={highlightTaskId === task.id}
                isPending={isPending}
                onClaim={() =>
                  run(() => claimHousekeepingTask(task.id), 'Task claimed — good luck!')
                }
              />
            ))}
          </div>
        </section>
      )}

      {doneToday.length > 0 && (
        <section className="space-y-3">
          <h3 className="technician-list-label">Recently completed</h3>
          <div className="space-y-2">
            {doneToday.map((task) => (
              <div key={task.id} className="technician-done-row">
                <span className="font-medium text-[var(--tech-fg)]">
                  Room {task.roomNumber ?? '?'} · {TASK_TYPE_CONFIG[task.taskType].label}
                </span>
                <CheckCircle className="h-4 w-4 text-[var(--brand-purple)]" />
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
