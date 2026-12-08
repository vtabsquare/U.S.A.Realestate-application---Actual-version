# OpenBid — Supabase, Brevo & Android PWA Setup Guide

This guide explains how to connect your **Supabase** backend, **Brevo** transactional emails, and **Android PWA** deployment for OpenBid.

---

## 1. Environment Variables (`.env`)

Copy `.env.example` to `.env` and fill in your **public** Supabase client keys:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
VITE_APP_URL=https://your-production-domain.com
VITE_MAPS_PROVIDER_KEY=
```

> **Security:** Never place `SUPABASE_SERVICE_ROLE_KEY` or `BREVO_API_KEY` in `VITE_*` variables. They belong strictly in Supabase Edge Function Secrets.

---

## 2. Database, RLS & Private Storage Setup (Supabase)

In accordance with `AGENTS.md` (which keeps `supabase/migrations/` reserved), the SQL setup scripts are located in `database/`. Run them **in order** inside your **Supabase Dashboard → SQL Editor**:

1. `database/001_initial_schema.sql` — Creates `profiles`, `user_roles`, `identity_submissions`, `identity_documents`, append-only `identity_review_audit`, buyer/seller/location tables, `auction_properties`, `property_images`, `app_settings`, and the signup trigger.
2. `database/002_rls_and_storage.sql` — Enables Row Level Security on every table, enforces the conservative default (`require_verified_id_for_browsing = true`), and creates the **private** `identity-documents` storage bucket.
3. `database/003_seed_demo_properties.sql` — Seeds 12 clearly labelled `DEMO DATA` US auction properties.

---

## 3. Deploy Edge Functions & Set Brevo Secrets

Install/login with the Supabase CLI (`npx supabase login`), link your project (`npx supabase link --project-ref YOUR_PROJECT_REF`), then set server secrets:

```sh
npx supabase secrets set \
  BREVO_API_KEY="xkeysib-your-brevo-api-key" \
  BREVO_SENDER_EMAIL="no-reply@yourdomain.com" \
  BREVO_SENDER_NAME="OpenBid Marketplace" \
  SITE_URL="https://your-production-domain.com"
```

Deploy all 5 Edge Functions:

```sh
npx supabase functions deploy send-auth-email --no-verify-jwt
npx supabase functions deploy submit-identity
npx supabase functions deploy admin-review-identity
npx supabase functions deploy admin-get-document-url
npx supabase functions deploy admin-manage-roles
```

### Connect Brevo to Supabase Auth (Send Email Hook)

To route **all** Auth emails (email verification, resend verification, password reset, email change) through **Brevo REST API**:

1. Open **Supabase Dashboard → Authentication → Hooks**.
2. Enable **Send Email Hook** and choose **HTTPS** (or Supabase Edge Function).
3. Point it to `https://YOUR_PROJECT_REF.supabase.co/functions/v1/send-auth-email`.
4. Copy the generated Hook Secret (`v1,whsec_...`) and set it as a secret:
   ```sh
   npx supabase secrets set SEND_EMAIL_HOOK_SECRET="v1,whsec_..."
   ```
5. In **Authentication → URL Configuration**:
   - Set **Site URL** to your production HTTPS URL (or `http://localhost:3000` for dev).
   - Add Redirect URLs:
     - `http://localhost:3000/verify-email`
     - `http://localhost:3000/reset-password`
     - `https://your-production-domain.com/verify-email`
     - `https://your-production-domain.com/reset-password`

---

## 4. Bootstrap the First Super Admin (Owner-Controlled)

Public signup can **never** create an `admin` or `super_admin`. After you register and verify your own account through the app UI, run this one-time SQL in **Supabase SQL Editor**:

```sql
insert into public.user_roles (user_id, role_id)
select p.id, r.id
from public.profiles p
join public.roles r on r.code = 'super_admin'
where lower(p.email) = lower('your-owner-email@yourdomain.com')
  and not exists (
    select 1 from public.user_roles ur
    where ur.user_id = p.id and ur.role_id = r.id and ur.revoked_at is null
  );
```

Once promoted, sign in and open `/admin` to review IDs and promote additional reviewers from the **Super Admin Controls** tab.

---

## 5. Android PWA Installation & Testing

- Deploy the app over **HTTPS** (`npm run build` outputs the Nitro/Cloudflare bundle in `.output/`).
- Open the site in **Chrome for Android** and tap **Install App** (or Chrome menu → *Add to Home screen / Install app*).
- Verify:
  - Launches full-screen (`display: standalone`) with `manifest.webmanifest` and icons.
  - Camera/gallery picker opens smoothly on `/onboarding/identity`.
  - Denying GPS on `/onboarding/location` falls back cleanly to manual US state/city/ZIP input.
  - `public/sw.js` caches only static shell assets and `/offline.html`, never Supabase API responses, auth tokens, or private ID images.
- If Google Play Store APK/AAB distribution is needed later, wrap the deployed web build using **Capacitor** or **Trusted Web Activity (PWABuilder)** outside Lovable against the exact same Supabase backend.

---

## 6. Pending Client Decisions (Section 19 Checklist)

Confirm these operational policies before production launch:
- Authorized identity reviewers, SLA, and escalation owner.
- Legal retention/deletion period for uploaded government IDs (`app_settings.id_retention_policy`).
- Whether date of birth or appeal/resubmission limits apply after rejection.
- Production auction inventory feed source (replacing `DEMO DATA`) and supported launch states.
- Optional paid Maps/Geocoding provider key (`VITE_MAPS_PROVIDER_KEY`) for interactive street tiles and exact ZIP geocoding.
