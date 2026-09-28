'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { ClipboardList, Copy, Download } from 'lucide-react'
import { toast } from 'sonner'
import { BulkActionBar } from '@/components/dashboard/bulk-action-bar'
import { BulkSelectCheckbox } from '@/components/dashboard/bulk-select-checkbox'
import { TablePagination } from '@/components/dashboard/table-pagination'
import {
  actionLabel,
  actorDisplay,
  actorLine,
  auditAmountNumber,
  auditEntityHref,
  auditReasonText,
  detailLines,
  entityLabel,
  inAuditDateRange,
  isMoneyOrException,
  type AuditViewerRole,
} from '@/lib/audit/present'
import { csvDate, csvFilename, csvMoney, downloadCsv } from '@/lib/export/download-csv'
import { copyToClipboard, logRef } from '@/lib/export/entity-refs'
import { usePagination } from '@/lib/hooks/use-pagination'
import { useRowSelection } from '@/lib/hooks/use-row-selection'
import type { AuditLogEntry } from '@/lib/data/audit-log'
import { APP_FIELD_CLASS } from '@/components/ui/form-field'

function formatWhen(value: string) {
  return new Date(value).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

type ScopeFilter = 'all' | 'money'

interface AuditLogPanelProps {
  entries: AuditLogEntry[]
  viewerRole: AuditViewerRole
  compact?: boolean
  hotelName?: string
}

export function AuditLogPanel({
  entries,
  viewerRole,
  compact = false,
  hotelName = '',
}: AuditLogPanelProps) {
  const [personId, setPersonId] = useState('all')
  const [fromDay, setFromDay] = useState('')
  const [toDay, setToDay] = useState('')
  const [scope, setScope] = useState<ScopeFilter>(viewerRole === 'owner' ? 'money' : 'all')

  const people = useMemo(() => {
    const byId = new Map<string, string>()
    for (const entry of entries) {
      const key = entry.actorId ?? 'system'
      if (!byId.has(key)) byId.set(key, actorLine(entry))
    }
    return [...byId.entries()].sort((a, b) => a[1].localeCompare(b[1]))
  }, [entries])

  const filtered = useMemo(() => {
    return entries.filter((entry) => {
      if (personId !== 'all' && (entry.actorId ?? 'system') !== personId) return false
      if (scope === 'money' && !isMoneyOrException(entry)) return false
      if (!inAuditDateRange(entry.createdAt, fromDay, toDay)) return false
      return true
    })
  }, [entries, personId, scope, fromDay, toDay])

  const selection = useRowSelection(entries, filtered)
  const pagination = usePagination(filtered, undefined, `${personId}:${scope}:${fromDay}:${toDay}`)

  function copyRefs() {
    void copyToClipboard(
      selection.selected.map((e) => logRef(e.id, 'AUD')).join(', '),
      `Copied ${selection.selected.length} log ref${selection.selected.length === 1 ? '' : 's'}`,
    )
  }

  function exportRows(rowsToExport: AuditLogEntry[], label: string) {
    const header = [
      'Reference',
      'When',
      'Who',
      'Role',
      'Type',
      'Action',
      'Amount (GHS)',
      'Reason',
      'Summary',
      'Details',
    ]
    const rows = rowsToExport.map((entry) => {
      const actor = actorDisplay(entry)
      const amount = auditAmountNumber(entry.details)
      return [
        logRef(entry.id, 'AUD'),
        csvDate(entry.createdAt),
        actor.name,
        actor.role ?? '',
        entityLabel(entry.entityType),
        actionLabel(entry.action),
        amount == null ? '' : csvMoney(amount),
        auditReasonText(entry.details),
        entry.summary,
        detailLines(entry.details, { omitMoney: true }).join('; '),
      ]
    })
    downloadCsv(csvFilename(hotelName, 'activity-log'), [header, ...rows])
    toast.success(`Exported ${rowsToExport.length} ${label}`)
  }

  return (
    <>
      <BulkActionBar
        count={selection.selected.length}
        onClear={selection.clear}
        ariaLabel="Bulk activity log actions"
        actions={[
          { key: 'refs', label: 'Copy refs', icon: Copy, onClick: copyRefs },
          {
            key: 'csv',
            label: 'Export selected',
            icon: Download,
            onClick: () =>
              exportRows(
                selection.selected,
                selection.selected.length === 1 ? 'selected entry' : 'selected entries',
              ),
          },
        ]}
      />

      <div className="surface-card overflow-visible">
        <div className="surface-card-accent" />
        <div className="surface-card-header flex flex-col gap-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <ClipboardList className="h-5 w-5 text-[var(--brand-action)]" />
              <div>
                <h3 className="text-lg font-semibold text-foreground">Activity log</h3>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  Money exceptions are recorded with a name and a reason. Filter by person and date, or show all activity.
                </p>
              </div>
            </div>
            {filtered.length > 0 && (
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                <BulkSelectCheckbox
                  checked={selection.allFilteredSelected}
                  onChange={selection.toggleAllFiltered}
                  aria-label="Select all log entries in this view"
                />
                Select all
              </label>
            )}
          </div>

          {entries.length > 0 && (
            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-pressed={scope === 'all'}
                  onClick={() => setScope('all')}
                  className={`filter-pill ${scope === 'all' ? 'filter-pill--active' : ''}`}
                >
                  All activity
                </button>
                <button
                  type="button"
                  aria-pressed={scope === 'money'}
                  onClick={() => setScope('money')}
                  className={`filter-pill ${scope === 'money' ? 'filter-pill--active' : ''}`}
                >
                  Money & exceptions
                </button>
              </div>
              <label className="flex min-w-0 items-center gap-2 text-xs font-semibold text-muted-foreground">
                Person
                <select
                  className={`${APP_FIELD_CLASS} max-w-full`}
                  value={personId}
                  onChange={(event) => setPersonId(event.target.value)}
                  aria-label="Filter by person"
                >
                  <option value="all">Everyone</option>
                  {people.map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                From
                <input
                  type="date"
                  value={fromDay}
                  onChange={(event) => setFromDay(event.target.value)}
                  className={APP_FIELD_CLASS}
                  aria-label="From date"
                />
              </label>
              <label className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                To
                <input
                  type="date"
                  value={toDay}
                  onChange={(event) => setToDay(event.target.value)}
                  className={APP_FIELD_CLASS}
                  aria-label="To date"
                />
              </label>
              {filtered.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    exportRows(filtered, filtered.length === 1 ? 'log entry' : 'log entries')
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-xs font-semibold text-foreground shadow-elevation-1"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export CSV
                </button>
              )}
            </div>
          )}
        </div>

        {entries.length === 0 ? (
          <p className="px-6 py-10 text-center text-sm text-muted-foreground">
            No activity recorded yet. Check-ins, reservations, room changes, and settings updates appear here.
          </p>
        ) : filtered.length === 0 ? (
          <p className="px-6 py-10 text-center text-sm text-muted-foreground">
            Nothing in this view. Widen the dates, choose another person, or show all activity.
          </p>
        ) : (
          <>
            <div className="space-y-3 p-4 md:hidden">
              {pagination.paginatedItems.map((entry) => (
                <div
                  key={entry.id}
                  className={`elevated-list-item p-4 ${selection.isSelected(entry.id) ? 'ring-2 ring-primary/25' : ''}`}
                >
                  <div className="flex items-start gap-3">
                    <BulkSelectCheckbox
                      checked={selection.isSelected(entry.id)}
                      onChange={() => selection.toggle(entry.id)}
                      aria-label={`Select log entry ${logRef(entry.id, 'AUD')}`}
                      className="mt-1"
                    />
                    <EntryBody entry={entry} viewerRole={viewerRole} compact={compact} />
                  </div>
                </div>
              ))}
            </div>

            <div className="hidden data-table-wrap overflow-x-auto px-4 sm:px-6 md:block">
              <table className="data-table w-full text-sm">
                <thead>
                  <tr>
                    <th className="w-10">
                      <BulkSelectCheckbox
                        checked={selection.allFilteredSelected}
                        onChange={selection.toggleAllFiltered}
                        aria-label="Select all visible log entries"
                      />
                    </th>
                    <th className="text-left font-semibold text-foreground">When</th>
                    <th className="text-left font-semibold text-foreground">Who</th>
                    {!compact && (
                      <th className="text-left font-semibold text-foreground">Type</th>
                    )}
                    <th className="text-left font-semibold text-foreground">What happened</th>
                  </tr>
                </thead>
                <tbody>
                  {pagination.paginatedItems.map((entry) => {
                    const actor = actorDisplay(entry)
                    return (
                      <tr
                        key={entry.id}
                        className={selection.isSelected(entry.id) ? 'is-selected' : ''}
                      >
                        <td>
                          <BulkSelectCheckbox
                            checked={selection.isSelected(entry.id)}
                            onChange={() => selection.toggle(entry.id)}
                            aria-label={`Select log entry ${logRef(entry.id, 'AUD')}`}
                          />
                        </td>
                        <td className="whitespace-nowrap text-muted-foreground">
                          {formatWhen(entry.createdAt)}
                        </td>
                        <td className="text-foreground">
                          <p>{actor.name}</p>
                          {actor.role && (
                            <p className="text-xs text-muted-foreground">{actor.role}</p>
                          )}
                        </td>
                        {!compact && (
                          <td className="text-muted-foreground">{entityLabel(entry.entityType)}</td>
                        )}
                        <td className="text-foreground">
                          <EntryBody entry={entry} viewerRole={viewerRole} compact={compact} hideWhen />
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <TablePagination
              page={pagination.page}
              totalPages={pagination.totalPages}
              totalItems={pagination.totalItems}
              rangeStart={pagination.rangeStart}
              rangeEnd={pagination.rangeEnd}
              onPageChange={pagination.setPage}
            />
          </>
        )}
      </div>
    </>
  )
}

function EntryBody({
  entry,
  viewerRole,
  compact,
  hideWhen = false,
}: {
  entry: AuditLogEntry
  viewerRole: AuditViewerRole
  compact: boolean
  hideWhen?: boolean
}) {
  const actor = actorDisplay(entry)
  const lines = detailLines(entry.details)
  const link = auditEntityHref(entry, viewerRole)

  return (
    <div className="min-w-0 flex-1">
      {!hideWhen && (
        <>
          <p className="text-xs text-muted-foreground">{formatWhen(entry.createdAt)}</p>
          <p className="mt-1 text-sm font-semibold text-foreground">{actor.name}</p>
          {actor.role && <p className="text-xs text-muted-foreground">{actor.role}</p>}
          {!compact && (
            <p className="mt-0.5 text-xs text-muted-foreground">{entityLabel(entry.entityType)}</p>
          )}
        </>
      )}
      <p className={`${hideWhen ? '' : 'mt-2 '}text-xs font-semibold text-muted-foreground`}>
        {actionLabel(entry.action)}
      </p>
      <p className="mt-0.5 text-sm text-foreground">{entry.summary}</p>
      {lines.length > 0 && (
        <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
          {lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      {link && (
        <Link href={link.href} className="mt-1 inline-block text-xs font-semibold text-primary hover:underline">
          {link.label}
        </Link>
      )}
    </div>
  )
}
