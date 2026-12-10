# OpenBid Native Android (`android-native`) — Corporate-Grade UI Redesign & UX Specification

> **Purpose:** Complete redesign and bug-fix specification for `android-native` (Kotlin + Jetpack Compose) and its `/api/mobile/*` bridge. Implement all changes cleanly **without breaking any existing Supabase, Auth, AI Onboarding, Offline Room Cache, or Questionnaire functionalities**.

---

## 1. Summary of Required Changes
1. **Corporate-Grade Mobile UI Overhaul:** Elevate all screens (`Home`, `Dashboard`, `Properties`, `Profile`, `Auth`, `Onboarding`) to an institutional fintech/real-estate mobile design system with clean spacing, refined button placement, and zero text-wrapping bugs.
2. **Post-Login Landing = `Properties`:** Once logged in (via Password, First-Time OTP, or Set Password, or on app launch with an active session), **always land directly on `Routes.PROPERTIES`** instead of `Routes.HOME` or `Routes.DASHBOARD`.
3. **Non-Scrollable, App-Like `Home` Screen:** Remove long vertical scrolling from `HomeScreen.kt`. Use a compact fixed-viewport layout with horizontal swipeable cards (`HorizontalPager` / `LazyRow`).
4. **Fix "Download agreement PDF" Error (`Only HTML requests are supported here`):** Ensure `/api/mobile/agreement-pdf` is live on Render and properly saves/opens the PDF on Android.
5. **Remove "Offline data" Card from `ProfileScreen.kt`:** Keep offline Room caching & background sync running silently under the hood, but remove the `Offline data` card (`Connection`, `Profile synced`, `Listings synced`, `Edits waiting to sync`, `Sync now`, `Clear offline listings`) from the Profile UI.

---

## 2. Corporate Design System (`Theme.kt` & `Components.kt`)
Upgrade the visual language across the app:
- **Color Palette:**
  - Primary Brand: `#4C1D95` / `#6D28D9` (Institutional Violet)
  - Dark Header / Surface Accent: `#0F0726` → `#1E1042` gradient
  - Canvas Background: `#F6F7FB` (soft cool neutral)
  - Card Surface: `#FFFFFF` with `1.dp` `#E5E7EB` hairline border and `18.dp`–`20.dp` corner radius
  - Semantic Status Pills: Emerald (`#ECFDF5` / `#047857`) for Verified/Done, Amber (`#FFFBEB` / `#B45309`) for Pending, Slate (`#F1F5F9` / `#475569`) for Neutral.
- **Top App Bar:**
  - Sleek dark header (`56.dp`) with `OpenBid` wordmark, compact location pill (`Austin, TX` / `Los Angeles, CA`), verification shield badge, and live/offline status dot.
- **Bottom Navigation Bar:**
  - Clean white bar with top hairline divider, 4 tabs: **`Properties`** (default after login), **`Home`**, **`Dashboard`**, **`Profile`**.
- **Typography & Overflow Rules:**
  - Never allow email addresses or long labels to break mid-domain (e.g. `.com` on a new line). Use `maxLines = 1, overflow = TextOverflow.Ellipsis` on key-value rows.

---

## 3. Post-Login Landing Destination (`OpenBidRoot.kt`, `AuthScreens.kt`, `SetPasswordScreen.kt`)
1. **`OpenBidRoot.kt`:**
   - If `auth.loading` finishes and `authenticated == true` (`auth.signedIn || auth.snapshot != null`):
     - `initialDestination = Routes.PROPERTIES` (when already signed in at launch).
     - When transitioning from `Routes.LOGIN` after sign-in, navigate to **`Routes.PROPERTIES`** (`popUpTo(0) { inclusive = true }`).
   - Reorder `tabs` so **`Properties`** is first (or keep tab order consistent while setting `Routes.PROPERTIES` as the start/landing tab).
   - Hardware Back Button on tabs: pressing Back on `Home`, `Dashboard`, or `Profile` returns to `Routes.PROPERTIES`; pressing Back on `Properties` shows the `"Exit OpenBid?"` dialog.
2. **`AuthScreens.kt` & `SetPasswordScreen.kt`:**
   - After `SignInResult.Success`, `verifyFirstTimeOtp` (when `mustSetPassword == false`), and `completeFirstTimePassword`:
     - Navigate directly to **`Routes.PROPERTIES`**.

---

## 4. Non-Scrollable, App-Like `HomeScreen.kt`
Replace the long vertically scrolling `HomeScreen` with a **single-viewport, native app experience** (fits comfortably on a standard phone screen without vertical scrolling):
1. **Top Region Header:**
   - Compact pill showing `Personalized for {City}, {State}` + subtle **Platform Overview | {State} Insights** segmented toggle (auto-alternating every 5 seconds, pausing on touch).
2. **Hero / Spotlight Card (Fixed Height ~240dp):**
   - Full-bleed architectural image with dark gradient scrim, crisp 2-line headline, 1-line subtitle, and **Explore {State} Properties →** CTA button (navigates to `Routes.PROPERTIES`).
3. **Horizontal Swipeable Benchmark Strip (`LazyRow` / `HorizontalPager`):**
   - Swipeable metric cards (`Typical Home Value (ZHVI)`, `Annual HPI Appreciation`, `Market Fact`) showing value, label, and `source_name · observation_date` — horizontal scroll only, keeping the screen compact and app-like.
4. **Bottom Quick-Action Row:**
   - Two side-by-side action tiles: **Browse Properties** (`Routes.PROPERTIES`) and **Onboarding Status** (`Routes.DASHBOARD`).

---

## 5. `ProfileScreen.kt` Cleanup & Corporate Polish
1. **Remove the `Offline data` Card Completely:**
   - Delete the `Offline data` section (`Connection`, `Profile synced`, `Listings synced`, `Edits waiting to sync`, `Sync now`, `Clear offline listings`) from `ProfileScreen.kt`.
   - Keep `OfflineDatabase`, `SyncManager`, and Room caching running silently in the background.
2. **Corporate Profile Header Card:**
   - Avatar initials circle (`HB` / `ER`), Full Legal Name, Email (`maxLines = 1, ellipsis`), Role pill (`Buyer` / `Seller`), and `Verified` badge in one clean header card.
3. **Account Summary Card:**
   - Clean aligned rows: Email Verified, Account Type, Enrolled State (fallback to `savedLocationState` if `preferences.state_code` is blank so it doesn't show `—` unnecessarily), Roles, and ID Verification status.
4. **Signed Agreement Card + Sign Out:**
   - Prominent **Download / View Signed Agreement PDF** button.
   - Clean **Sign Out** button (`OutlinedButton` in destructive red tint) at the bottom.

---

## 6. Fix "Download agreement PDF" (`Only HTML requests are supported here`)
### Root Cause
`MobileApi.kt` calls `POST $baseUrl/api/mobile/agreement-pdf`, and the Render deployment was returning TanStack Router's HTML fallback error (`"Only HTML requests are supported here"`) when `/api/mobile/$action.ts` wasn't deployed or matched.

### Required Fix
1. **Web Backend (`src/routes/api/mobile/$action.ts`):**
   - Verify `src/routes/api/mobile/$action.ts` is committed, pushed, and deployed on Render (`https://u-s-a-realestate-application-actual.onrender.com`).
   - Confirm `POST /api/mobile/agreement-pdf` with `Authorization: Bearer <accessToken>` returns JSON `{ pdfBase64, fileName }` with `200 OK` and `Content-Type: application/json`.
2. **Android Client (`MobileApi.kt` & `Files.kt` & `ProfileScreen.kt`):**
   - Send both `Authorization: Bearer <accessToken>` header and JSON body `{}` with `Content-Type: application/json`.
   - In `Files.kt`, add a `savePdfToDownloads(context, base64, fileName)` helper using `MediaStore.Downloads` (API 29+) with fallback to `FileProvider` so the PDF is visibly saved in the phone's **Downloads** folder **and** opened via `Files.openPdf(context, uri)`, with a confirmation snackbar (`"Saved to Downloads"`).

---

## 7. `DashboardScreen.kt` & `PropertiesScreen.kt` Polish
- **`DashboardScreen.kt`:**
  - Compact gradient welcome banner (`Buyer / Seller` + `Verified` pill + completion ring/bar).
  - Single prominent **"Next Action"** card (or **"Browse Properties →"** when complete).
  - Clean 3-row **Onboarding Stages** list with tappable chevrons (`Government ID Verification`, `Questionnaire`, `Preferred US Location`).
- **`PropertiesScreen.kt`:**
  - Sticky search bar + compact filter chips (`All`, `Single-family`, `Condo`, `Land`, `Commercial`) in a horizontal `LazyRow`.
  - Rich property cards with `16:9` photo, `DEMO` / status badge overlay, formatted `$` starting bid, `beds · baths · sqft`, city/state, and tappable detail view (`PropertyDetailScreen`).

---

## 8. Verification Checklist After Implementation
1. **Login / Register → Lands on `Properties`:** Sign in with password or OTP → lands directly on `PropertiesScreen`.
2. **`HomeScreen`:** Fits cleanly on screen without vertical scrolling; horizontal swipeable benchmarks & 5-second hero rotation work smoothly.
3. **`ProfileScreen`:** `Offline data` card is gone; email does not wrap awkwardly; **Download agreement PDF** downloads & opens the PDF with zero `"Only HTML requests are supported here"` error.
4. **Build & Test:**
   - Web: `npm run build && npx tsc --noEmit` passes.
   - Android: `.\gradlew.bat assembleDebug` builds cleanly.
