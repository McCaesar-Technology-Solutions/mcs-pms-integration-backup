import { defineConfig, devices } from '@playwright/test'

const e2eSentryPlaceholder = 'https://public@o0.ingest.sentry.io/0'

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:3000'

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? 'github' : 'list',
  timeout: 30_000,
  use: {
    baseURL,
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: 'npm run start',
    url: `${baseURL}/login`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    // Production start disables public signup by default; e2e needs the form.
    // Placeholder DSNs satisfy startup validation. They are not production credentials.
    env: {
      ...process.env,
      DISABLE_PUBLIC_SIGNUP: 'false',
      SENTRY_DSN: process.env.SENTRY_DSN?.trim() || e2eSentryPlaceholder,
      NEXT_PUBLIC_SENTRY_DSN: process.env.NEXT_PUBLIC_SENTRY_DSN?.trim() || e2eSentryPlaceholder,
    },
  },
})
