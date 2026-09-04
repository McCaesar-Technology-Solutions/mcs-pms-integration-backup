# Demo product shell (Stage A)

Fixture-backed role playground for investors and prospects. **Not** Mojo production and **not** a live hotel database.

## What it is

- Separate Vercel project (own domain) with `DEMO_MODE=true`
- Home page = role picker (Owner / Manager / Receptionist / Technician / Guest)
- Cookie persona unlocks the real UI shells with canned sample data
- Banner: “Demo mode — sample data only”
- Switch role / sign out returns to the picker

## Env (demo deploy only)

```bash
DEMO_MODE=true
DEMO_PRODUCT_NAME=Harbor
DEMO_PRODUCT_TAGLINE=Property management for hospitality
NEXT_PUBLIC_APP_URL=https://your-demo-domain.com
```

Do **not** point this deploy at Mojo’s Supabase URL or Mojo `NEXT_PUBLIC_APP_URL`. Ready check fails closed if either contains `mojo`.

Supabase keys are optional in demo mode (stub client). Unset them on the demo project.

## Local try

```bash
DEMO_MODE=true npm run dev
```

Open `/` → pick a role.

## Mojo production

Leave `DEMO_MODE` unset (or `false`). Behavior unchanged.
