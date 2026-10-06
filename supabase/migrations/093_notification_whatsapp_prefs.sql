-- Guest stay WhatsApp toggles. Missing keys default to enabled in application code.

ALTER TABLE hotels
  ADD COLUMN IF NOT EXISTS notification_whatsapp_prefs jsonb NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN hotels.notification_whatsapp_prefs IS
  'WhatsApp template toggles for guest stay alerts; missing keys default to enabled. See lib/notifications/whatsapp-preferences.ts.';

