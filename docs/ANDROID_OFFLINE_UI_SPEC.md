# OpenBid Android Application — Offline-First Native-Style UI Specification

## 1. Objective
Deliver a dedicated, app-like Android UI experience on top of the existing Capacitor (`capacitor.config.ts` + `android/`) setup so the application:
- **Boots and remains usable 100% of the time**, even with zero internet connectivity.
- Uses **mobile-native layouts** (bottom tab navigation, swipeable horizontal carousels, thumb-friendly cards, sticky headers, and safe-area padding) rather than a shrunk desktop layout.
- Clearly indicates when the user is viewing **cached offline data** (with the last-synced timestamp) versus live data.

---

## 2. Offline-First Architecture

### A. Always-Available Bundled Shell
Because Capacitor bundles the built web assets (`npm run build` → `npx cap sync android`) directly inside the Android APK/AAB:
- All core routes, UI components, icons, and local fallback images (`/images/hero-residence.jpg`, `/images/villa-sunset.jpg`, `/images/interior-values.jpg`) are stored **on-device** inside the APK.
- The Android WebView never shows a generic browser *"You are offline"* error page; it always renders the full OpenBid mobile shell immediately on launch.

### B. Local Data Persistence Layer
Store a lightweight, versioned snapshot in **IndexedDB** (or `@capacitor/preferences` / `@capacitor-community/sqlite`) keyed by `user_id`:
1. **User Profile & Region Snapshot**:
   - `state_code`, `city`, `account_type`, `identity_status`, and onboarding stage unlock flags.
   - Ensures the app knows the user's registered region (e.g., `TX`, `FL`, `CA`, `NY`) immediately offline.
2. **Regional Ads & Verified Market Stats Cache**:
   - Last-fetched `regional_advertisements` and `regional_market_stats` (preserving `source_name` and `observation_date`).
   - Cached locally after every successful online load or 24-hour scheduled sync.
3. **Featured & Saved Property Cache**:
   - Last-fetched `auction_properties` list and thumbnails for the user's state.
4. **Offline Action Queue**:
   - Draft edits to **Buyer/Seller Questionnaires** or **Preferred US Location** can be saved locally with a `pending_sync` badge and automatically pushed to Supabase when connectivity returns.

### C. Connectivity & Auto-Sync (`@capacitor/network`)
- Listen to `Network.addListener('networkStatusChange', ...)` on app startup.
- **Offline state**: Display a slim, non-intrusive top status pill:
  - *"Offline Mode · Showing data synced on {date/time}"*
- **Reconnect state**: Automatically flush any queued offline edits and trigger a background refresh of regional ads, market stats, and properties.

---

## 3. Special Android Mobile Layouts

### A. Mobile Shell & Navigation
- **Top App Bar (56dp height)**:
  - Left: `OpenBid` mark + active region pill (e.g., `TX` or `Austin, TX`).
  - Right: Connectivity indicator dot (green = live, amber = offline cached) + verification badge.
- **Bottom Navigation Bar (56dp + `env(safe-area-inset-bottom)`)**:
  - Single-thumb reachability with 48dp+ touch targets:
    1. **Home** (`/`) — Regional Spotlight & Carousel
    2. **Dashboard** (`/dashboard`) — Onboarding & Verification Status
    3. **Properties** (`/properties`) — Auction Discovery Feed
    4. **Profile** (`/profile`) — Account, Agreements & Offline Cache Controls
- **Android Hardware Back Button**:
  - Intercept `App.addListener('backButton')` to navigate back in router history or show an exit confirmation on the root tab.

### B. Regional Advertisement Mobile Layout (`/`)
Designed specifically for 360px–430px viewports:
1. **Compact Regional Hero Card**:
   - Full-width rounded card (`rounded-2xl`, `aspect-[4/3]`) with gradient overlay, state badge, crisp 2-line headline, and full-width primary CTA button (`min-h-[48px]`).
2. **Swipeable Carousel (`scroll-snap-type: x mandatory`)**:
   - Horizontal snap-scroll cards (`85vw` width so the next card peeks in from the right edge, signaling swipeability).
   - Works smoothly with touch gestures even offline.
3. **2x2 Market Benchmark Grid**:
   - Compact metric cards showing **Estimated Home Value**, **Annual Appreciation**, **Agricultural/Residential Land Value** with `source_name` and `observation_date` footer.
   - Hidden automatically if no verified data is cached/available for that metric.
4. **Collapsible Regional Facts Accordion**:
   - Keeps vertical scroll clean by letting users tap to expand regional growth & housing facts.
5. **Horizontal Featured Property Strip**:
   - Swipeable property cards with cached image, `DEMO` / status pill, city/state, and starting bid.

### C. Dedicated Offline States (No Dead Ends)
- **Cached View Available**: Full UI renders seamlessly with cached regional ads, stats, and property cards + an *"Offline"* badge.
- **First-Time Offline (No Cache Yet)**: Displays a clean native-style empty card with the user's registered state name, bundled local architecture imagery, and a **"Retry Connection"** button — never a blank screen or raw network error.

---

## 4. Native Capacitor Polish
- **Status Bar (`@capacitor/status-bar`)**: Match brand theme (`#1a0b3b` dark header / light text on dark hero, or light surface on inner screens).
- **Splash Screen (`@capacitor/splash-screen`)**: Hold splash briefly while hydrating the local offline cache so the first frame renders with data immediately.
- **Pull-to-Refresh**: On `Home`, `Dashboard`, and `Properties`, pulling down triggers a live Supabase refresh when online, or shows a brief toast *"You are offline — showing saved data"* when disconnected.

---

## 5. Build & Sync Workflow
1. Build the production web bundle:
   ```bash
   npm run build
   ```
2. Sync web assets and Capacitor plugins into the Android project:
   ```bash
   npx cap sync android
   ```
3. Open in Android Studio to build APK / AAB or run on an emulator/device:
   ```bash
   npx cap open android
   ```
