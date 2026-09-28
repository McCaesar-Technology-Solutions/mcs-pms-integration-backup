'use client'

import { useEffect, useState, useTransition } from 'react'
import { MessageCircle } from 'lucide-react'
import { updateWhatsAppNotificationPreferences } from '@/app/actions/settings'
import { ToggleSwitch } from '@/components/ui/toggle-switch'
import {
  WHATSAPP_PREF_KEYS,
  WHATSAPP_PREF_LABELS,
  mergeWhatsAppPrefs,
  type NotificationWhatsAppPrefs,
  type WhatsAppPrefKey,
} from '@/lib/notifications/whatsapp-preferences'

interface WhatsAppNotificationPreferencesPanelProps {
  hotelId: string
  initialPrefs?: NotificationWhatsAppPrefs | null
}

export function WhatsAppNotificationPreferencesPanel({
  hotelId,
  initialPrefs,
}: WhatsAppNotificationPreferencesPanelProps) {
  const [prefs, setPrefs] = useState(() => mergeWhatsAppPrefs(initialPrefs))
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    setPrefs(mergeWhatsAppPrefs(initialPrefs))
    setError(null)
    setSaved(false)
  }, [hotelId, initialPrefs])

  function toggle(key: WhatsAppPrefKey) {
    setPrefs((current) => ({ ...current, [key]: !current[key] }))
    setSaved(false)
  }

  function handleSave() {
    setError(null)
    setSaved(false)
    startTransition(async () => {
      const result = await updateWhatsAppNotificationPreferences({ hotelId, prefs })
      if (!result.success) {
        setError(result.error)
        return
      }
      setSaved(true)
      setTimeout(() => setSaved(false), 3000)
    })
  }

  return (
    <div className="surface-card overflow-hidden">
      <div className="surface-card-accent" />
      <div className="surface-card-header">
        <div className="flex items-center gap-2">
          <MessageCircle className="h-5 w-5 text-[var(--brand-action)]" />
          <div>
            <h3 className="text-lg font-semibold text-foreground">WhatsApp notifications</h3>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Guest stay messages use approved templates. They send only after each template id is
              configured. Turn a message off here to skip it for this property.
            </p>
          </div>
        </div>
      </div>
      <div className="space-y-6 p-6">
        <ul className="card-list-tray">
          {WHATSAPP_PREF_KEYS.map((key) => (
            <li
              key={key}
              className="elevated-list-item flex items-center justify-between gap-4 px-4 py-3.5"
            >
              <p className="text-sm font-medium text-foreground">{WHATSAPP_PREF_LABELS[key]}</p>
              <ToggleSwitch
                checked={prefs[key]}
                onChange={() => toggle(key)}
                aria-label={`${WHATSAPP_PREF_LABELS[key]} — ${prefs[key] ? 'on' : 'off'}`}
              />
            </li>
          ))}
        </ul>
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {saved && (
          <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
            WhatsApp preferences saved.
          </p>
        )}
        <div className="flex justify-end">
          <button
            type="button"
            onClick={handleSave}
            disabled={pending}
            className="rounded-lg bg-primary px-6 py-2.5 text-sm font-semibold text-primary-foreground transition-all hover:-translate-y-0.5 hover:shadow-elevation-2 disabled:opacity-50"
          >
            {pending ? 'Saving…' : 'Save WhatsApp settings'}
          </button>
        </div>
      </div>
    </div>
  )
}
