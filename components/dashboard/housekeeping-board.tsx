'use client'

import { useEffect, useState } from 'react'
import { LayoutGrid, List, Smartphone } from 'lucide-react'
import Link from 'next/link'
import { HousekeepingKanban } from '@/components/dashboard/housekeeping-kanban'
import { HousekeepingTableView } from '@/components/dashboard/housekeeping-table-view'
import type { HousekeepingTaskView } from '@/lib/housekeeping/task-view'

interface HousekeepingBoardProps {
  tasks: HousekeepingTaskView[]
  rooms: { id: string; number: string }[]
  staff: { id: string; name: string }[]
  canManage?: boolean
  currentUserId?: string
  highlightTaskId?: string
  hotelName?: string
}

export function HousekeepingBoard(props: HousekeepingBoardProps) {
  const { highlightTaskId, hotelName, ...boardProps } = props
  const [view, setView] = useState<'kanban' | 'list'>(() =>
    typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches ? 'list' : 'kanban',
  )

  useEffect(() => {
    if (!highlightTaskId) return
    const el = document.getElementById(`hk-task-${highlightTaskId}`)
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    el.classList.add('hk-task--highlight')
    const timer = window.setTimeout(() => el.classList.remove('hk-task--highlight'), 3000)
    return () => window.clearTimeout(timer)
  }, [highlightTaskId, view])

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Link
          href="/mobile/housekeeping"
          className="inline-flex items-center gap-2 rounded-lg bg-secondary px-3 py-2 text-sm font-semibold text-foreground shadow-elevation-1 transition-all hover:shadow-elevation-2 md:hidden"
        >
          <Smartphone className="h-4 w-4" />
          Mobile view
        </Link>
        <div className="rooms-view-toggle" role="tablist" aria-label="Housekeeping view">
          <button
            type="button"
            role="tab"
            aria-selected={view === 'kanban'}
            className={`rooms-view-toggle__btn ${view === 'kanban' ? 'rooms-view-toggle__btn--active' : ''}`}
            onClick={() => setView('kanban')}
          >
            <LayoutGrid className="h-4 w-4" />
            Board
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'list'}
            className={`rooms-view-toggle__btn ${view === 'list' ? 'rooms-view-toggle__btn--active' : ''}`}
            onClick={() => setView('list')}
          >
            <List className="h-4 w-4" />
            List
          </button>
        </div>
      </div>

      {view === 'kanban' ? (
        <HousekeepingKanban {...boardProps} hotelName={hotelName} />
      ) : (
        <HousekeepingTableView {...boardProps} />
      )}
    </div>
  )
}
