# OpenBid Native Android APK — Shared Backend Integration Guide

## 1. Current State vs. Target Architecture

### Current Setup (`capacitor.config.ts`)
- `appId`: `com.openbid.marketplace`
- `appName`: `OpenBid`
- Currently, Capacitor loads `server.url` (`http://192.168.1.6:8081`) inside an Android WebView, meaning the Android app is **serving the web UI over the network** rather than bundling native screens inside the `.apk`.

### Target Setup (Native UI in `.apk` + Shared Backend)
- **Frontend (Android `.apk`):** Built natively in **Kotlin + Jetpack Compose** (inside `android/` or a dedicated Kotlin module), compiled directly into the `.apk` so all layouts, navigation, and animations are **100% native and always available offline**.
- **Backend (Shared with Web App):** Reuses the **exact same Supabase project** (Auth, PostgreSQL, Row-Level Security, RPCs, Private Storage) and **server endpoints** (Brevo OTP emails, PDF agreement generation, ID document upload).

---

## 2. Shared Backend Architecture

```text
┌───────────────────────────┐       ┌───────────────────────────────┐
│   Web App (TanStack/Vite) │       │  Native Android APK (Compose) │
└─────────────┬─────────────┘       └───────────────┬───────────────┘
              │                                     │
              ├─────────────────┬───────────────────┤
              ▼                 ▼                   ▼
     ┌────────────────┐ ┌───────────────┐ ┌──────────────────────┐
     │ Supabase Auth  │ │ PostgreSQL +  │ │ Server Endpoints     │
     │ (JWT Sessions) │ │ RLS + RPCs    │ │ (Brevo OTP, PDF, ID) │
     └────────────────┘ └───────────────┘ └──────────────────────┘
```

### Security Rule for `.apk` Credentials
- **Safe to include in Android `BuildConfig`:**
  - `SUPABASE_URL`
  - `SUPABASE_ANON_KEY`
  - `APP_API_BASE_URL` (your deployed web server URL for Brevo OTP / PDF / ID endpoints)
- **NEVER include in the `.apk`:**
  - `SUPABASE_SERVICE_ROLE_KEY`
  - `BREVO_API_KEY`

---

## 3. Recommended Android Tech Stack
- **UI:** Jetpack Compose + Material 3
- **Navigation:** Navigation Compose (Bottom Bar: `Home`, `Dashboard`, `Properties`, `Profile`)
- **Backend SDK:** `io.github.jan-tennert.supabase` (`supabase-kt`: `gotrue-kt`, `postgrest-kt`, `storage-kt`)
- **Networking (Server Endpoints):** Ktor Client or Retrofit
- **Offline Cache:** Room Database (ads, market stats, properties) + Jetpack DataStore (user region, session preferences)
- **Images:** Coil (`AsyncImage` with disk cache + bundled drawable fallbacks)

---

## 4. Shared Supabase Tables, RPCs & Server Endpoints

### A. Authentication & User Profile
- **Auth:** `supabase.auth.signInWith(Email)` / `signOut()` / JWT session persistence.
- **Brevo OTP & Registration:** Call your existing server endpoints (same logic as `src/lib/server-actions.ts`) so Brevo API keys stay on the server.
- **Tables read/written by Android (protected by existing RLS):**
  - `profiles` (`id`, `full_legal_name`, `display_name`, `email`, `account_type`, `preferences.state_code`)
  - `user_roles` + `roles` (determine `buyer`, `seller`, `admin`, `super_admin`)

### B. Regional Personalization & Market Stats (Landing / Home Tab)
1. **Resolve Region:** Read `user_locations.state_code` (if saved) or fallback to `profiles.preferences.state_code`. Visitors can pick a state locally.
2. **Fetch Active Regional Ads:**
   - Query `regional_advertisements` where `state_code = activeState` and `is_active = true`, ordered by `priority`.
3. **Fetch Verified Market Stats & Facts:**
   - Query `regional_market_stats` where `state_code = activeState` and `is_active = true`, ordered by `priority`.
   - Always display `source_name` and `observation_date` (e.g., Zillow Research ZHVI, FHFA House Price Index, U.S. Census Bureau, USDA NASS).
4. **Fetch Featured Properties:**
   - Call RPC `get_regional_featured_properties(p_state_code = activeState, p_limit = 3)`.

### C. Linear Onboarding & Questionnaires
- **Stage 1 — Government ID Verification:**
  - Read `identity_submissions` for status (`not_started`, `pending_review`, `verified`, etc.).
  - Upload front/back/identity_page images via your server endpoint (which validates magic bytes, hashes SHA-256, and writes to private bucket `identity-documents`).
- **Stage 2 — Questionnaires:**
  - Buyer: `buyer_profiles` + `buyer_property_preferences`
  - Seller: `seller_profiles` + `seller_portfolio_profiles`
  - *UX Rule:* Show saved summary first if data exists, with an **Edit Preferences** button to open the form.
- **Stage 3 — Preferred US Location:**
  - `user_locations` (`entry_mode`, `state_code`, `city`, `zip_code`, `latitude`, `longitude`, `radius_miles`, `location_confirmed`).
  - *UX Rule:* Show saved location summary first if present, with **Edit Preferences** to update.
- **Stage 4 — Property Discovery:**
  - Query `auction_properties` + `property_images` (enforced by `can_browse_properties(auth.uid())` RLS).

---

## 5. Native `.apk` Screen & Offline Layout Blueprint

1. **Always-Available Native Shell:**
   - All screens are compiled Compose `@Composable` functions inside the `.apk` — **no WebView URL required**.
2. **Home Screen (Alternating Hero + Regional Stats):**
   - Top card alternates smoothly every 5 seconds (`LaunchedEffect` + `AnimatedContent`) between **Platform Overview** and **{State} Market & Stats**, pausing automatically on touch/interaction.
   - Below: Horizontal `LazyRow` carousel of regional highlights + Featured Properties.
3. **Offline-First Behavior (`Room` + `ConnectivityManager`):**
   - Every successful Supabase fetch caches `regional_advertisements`, `regional_market_stats`, and `auction_properties` into local **Room** tables.
   - When offline, the app renders immediately from **Room** with a top status pill: *"Offline Mode · Showing last synced data"*.
   - Questionnaire/Location edits can be queued locally and synced automatically when network returns.

---

## 6. Suggested Implementation Order for Your Team
1. **Project Setup:** Add `supabase-kt`, `ktor`, `room`, `coil`, and `navigation-compose` to `android/app/build.gradle`.
2. **Auth & Session Layer:** Connect `supabase-kt` Auth with `SUPABASE_URL` + `SUPABASE_ANON_KEY` and test login against your existing Supabase project.
3. **Data & Offline Cache Layer:** Create DTOs matching `src/types/database.ts` + Room entities for `RegionalAdvertisement`, `RegionalMarketStat`, and `AuctionProperty`.
4. **Native Compose Screens:** Build `HomeScreen` (with 5s animated regional stats), `DashboardScreen`, `OnboardingScreens` (summary-first + edit), `PropertiesScreen`, and `ProfileScreen`.
5. **Release Build:** Generate signed `.apk` / `.aab` from Android Studio (`Build → Generate Signed Bundle / APK`).
