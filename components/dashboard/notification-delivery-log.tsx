import {
  notificationChannelLabel,
  notificationStatusLabel,
  notificationTemplateLabel,
} from '@/lib/notifications/template-label'
import type { NotificationDeliveryRow } from '@/lib/data/notification-log'

function formatWhen(value: string) {
  return new Date(value).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function NotificationDeliveryLog({ entries }: { entries: NotificationDeliveryRow[] }) {
  return (
    <section className="surface-card overflow-hidden">
      <div className="surface-card-accent" />
      <div className="surface-card-header">
        <h3 className="text-lg font-semibold text-foreground">Delivery log</h3>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Recent SMS and email for this property. The message text is not shown.
        </p>
      </div>
      <div className="p-6">
        {entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">No alerts have been recorded yet.</p>
        ) : (
          <ul className="card-list-tray">
            {entries.map((entry) => (
              <li
                key={entry.id}
                className="elevated-list-item flex flex-col gap-1 px-4 py-3.5 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">
                    {notificationTemplateLabel(entry.templateKey)}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {notificationChannelLabel(entry.channel)}
                    {' · '}
                    {formatWhen(entry.createdAt)}
                    {entry.recipient ? ` · ${entry.recipient}` : ''}
                  </p>
                  {entry.status !== 'sent' && entry.errorMessage ? (
                    <p className="mt-1 text-sm text-muted-foreground">{entry.errorMessage}</p>
                  ) : null}
                </div>
                <p
                  className={`text-sm font-medium ${
                    entry.status === 'failed'
                      ? 'text-red-700'
                      : entry.status === 'skipped'
                        ? 'text-amber-800'
                        : 'text-emerald-800'
                  }`}
                >
                  {notificationStatusLabel(entry.status)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
