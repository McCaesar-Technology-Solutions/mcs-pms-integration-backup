import { SettingsPanel } from '@/components/dashboard/settings-panel'
import { NotificationPreferencesPanel } from '@/components/dashboard/notification-preferences-panel'
import { EmailNotificationPreferencesPanel } from '@/components/dashboard/email-notification-preferences-panel'
import { WhatsAppNotificationPreferencesPanel } from '@/components/dashboard/whatsapp-notification-preferences-panel'
import { AuditLogPanel } from '@/components/dashboard/audit-log-panel'
import { GuestRulesPanel } from '@/components/dashboard/guest-rules-panel'
import { GuestPortalSettingsPanel } from '@/components/dashboard/guest-portal-settings-panel'
import { ReservationLifecycleSettingsPanel } from '@/components/dashboard/reservation-lifecycle-settings-panel'
import { AirbnbSyncPanel } from '@/components/dashboard/airbnb-sync-panel'
import { PageHeader } from '@/components/dashboard/page-header'
import { PageTabShell } from '@/components/dashboard/page-tab-shell'
import { getActiveHotelSettings } from '@/lib/data/settings'
import { getChannelIcalFeeds } from '@/lib/data/channel-ical'
import { getWebsiteListingMaps } from '@/lib/data/website-listing-maps'
import { WebsiteListingMapsPanel } from '@/components/dashboard/website-listing-maps-panel'
import { getAuditLog } from '@/lib/data/audit-log'
import { getProfile } from '@/lib/auth/get-profile'
import { getNotificationDeliveryLog } from '@/lib/data/notification-log'
import { NotificationDeliveryLog } from '@/components/dashboard/notification-delivery-log'
import { createAdminClient } from '@/lib/supabase/admin'

const SETTINGS_HASH_TO_TAB: Record<string, string> = {
  'guest-portal': 'guest-portal',
  'guest-feedback': 'guest-portal',
  notifications: 'alerts',
  'audit-log': 'activity',
  'sms-log': 'alerts',
  airbnb: 'channels',
  website: 'channels',
  channels: 'channels',
}

export default async function SettingsPage() {
  const hotelSettings = await getActiveHotelSettings()
  const [profile, auditLog, channelFeeds, listingMaps, rooms, deliveryLog] = await Promise.all([
    getProfile(),
    getAuditLog(),
    hotelSettings ? getChannelIcalFeeds(hotelSettings.id) : Promise.resolve([]),
    hotelSettings ? getWebsiteListingMaps(hotelSettings.id) : Promise.resolve([]),
    (async () => {
      if (!hotelSettings) return [] as { id: string; number: string }[]
      const admin = createAdminClient()
      const { data } = await admin
        .from('rooms')
        .select('id, number')
        .eq('hotel_id', hotelSettings.id)
        .order('number')
      return (data ?? []).map((r) => ({ id: r.id, number: r.number }))
    })(),
    hotelSettings ? getNotificationDeliveryLog(hotelSettings.id) : Promise.resolve([]),
  ])

  return (
    <div className="page-shell page-content-stack">
      <PageHeader
        badge="Configuration"
        title="Settings"
        description="Manage property details, guest portal, alerts, and activity history."
      />

      <PageTabShell
        hashToTab={SETTINGS_HASH_TO_TAB}
        defaultTab="property"
        tabs={[
          { id: 'property', label: 'Property' },
          { id: 'channels', label: 'Channels' },
          { id: 'guest-portal', label: 'Guest portal' },
          { id: 'alerts', label: 'Alerts' },
          { id: 'activity', label: 'Activity' },
        ]}
        panels={{
          property: (
            <>
              <SettingsPanel hotelSettings={hotelSettings} profile={profile} />
              {hotelSettings != null && (
                <ReservationLifecycleSettingsPanel hotelSettings={hotelSettings} />
              )}
            </>
          ),
          channels:
            hotelSettings != null ? (
              <>
                <AirbnbSyncPanel
                  hotelId={hotelSettings.id}
                  propertyName={hotelSettings.name}
                  rooms={rooms}
                  feeds={channelFeeds}
                />
                <WebsiteListingMapsPanel
                  hotelId={hotelSettings.id}
                  rooms={rooms}
                  maps={listingMaps}
                />
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                Add a property first to connect Airbnb calendars.
              </p>
            ),
          'guest-portal':
            hotelSettings != null ? (
              <>
                <GuestPortalSettingsPanel
                  hotelId={hotelSettings.id}
                  propertyName={hotelSettings.name}
                />
                <GuestRulesPanel hotelId={hotelSettings.id} propertyName={hotelSettings.name} />
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                Add a property first to configure the guest portal.
              </p>
            ),
          alerts:
            hotelSettings != null ? (
              <div className="space-y-6">
                <div className="grid gap-6 xl:grid-cols-2">
                  <NotificationPreferencesPanel
                    hotelId={hotelSettings.id}
                    initialPrefs={hotelSettings.notificationSmsPrefs}
                  />
                  <EmailNotificationPreferencesPanel
                    hotelId={hotelSettings.id}
                    propertyName={hotelSettings.name}
                    initialPrefs={hotelSettings.notificationEmailPrefs}
                    initialFromEmail={hotelSettings.notificationFromEmail}
                  />
                  <WhatsAppNotificationPreferencesPanel
                    hotelId={hotelSettings.id}
                    initialPrefs={hotelSettings.notificationWhatsAppPrefs}
                  />
                </div>
                <NotificationDeliveryLog entries={deliveryLog} />
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                Add a property first to configure alerts.
              </p>
            ),
          activity: (
            <AuditLogPanel
              entries={auditLog}
              viewerRole="owner"
              hotelName={hotelSettings?.name ?? ''}
            />
          ),
        }}
      />
    </div>
  )
}
