# OpenBid Android (`android-native-coroprate ui`) — Deep Emerald Corporate UI, Page Animations & Unified Profile Specification

> **Target Project:** `C:\Users\91733\Downloads\08 12 26 -US realestate app\android-native-coroprate ui`  
> **Goal:** Match the refined **Deep Forest Emerald & Warm Cream/Gold** corporate UI mockup, add smooth animated page transitions, unify **Dashboard + Profile** into a single **Profile** tab, and apply the same clean emerald aesthetic to the **Login / Auth / AI Onboarding** screens — **without breaking any existing Supabase, AI Onboarding, Offline Room Cache, or Questionnaire functionalities**.

---

## 1. Visual Design System (`ui/theme/Theme.kt` & `ui/components/Components.kt`)

### Color Palette
- **Top Bar / Dark Hero / Primary Action:**
  - `Brand.Dark` = `#0A2E26` (Deep Forest Emerald)
  - `Brand.Primary` = `#0D3B30` (Rich Emerald for primary buttons, active bottom-nav pill, active filter chips)
  - `Brand.PrimarySoft` = `#E6F4EE` (Mint tint for active/verified badges)
  - `Brand.Gold` = `#F5E6C4` (Warm Cream/Gold for dark-hero CTA buttons like `"Explore Maryland Properties →"`, with `#0A2E26` dark text)
  - `Brand.GoldAccent` = `#D97706` / `#F3D999` (Progress bar fill & verification shield icon)
- **Surfaces & Borders:**
  - `Background` = `#F4F6F5` (soft cool off-white)
  - `Surface` = `#FFFFFF` with `1.dp` `#E2E8F0` hairline border and `18.dp`–`20.dp` rounded corners
  - `MutedText` = `#64748B`
- **Status Pills:**
  - Verified / Done / Live Auction / Preferred Property Type: `#E6F4EE` background, `#0D6E4E` text
  - DEMO / Within USD Budget: `#FEF3C7` background, `#92400E` text

### Top App Bar (`OpenBidRoot.kt`)
- Background: `#0A2E26` (`Brand.Dark`)
- Left: House/Logo icon + `OpenBid` bold white wordmark + compact dark-pill location chip (`Austin, MD` with gold pin icon)
- Right: **Sign Out icon button** (when signed in, opens a quick `"Sign out of OpenBid?"` confirmation dialog) + Gold verification shield icon (when verified) + green/amber connectivity dot

---

## 2. Smooth Page & Component Animations (`OpenBidRoot.kt`, `HomeScreen.kt`)

### A. `NavHost` Route Transitions
Replace static screen swaps in `OpenBidRoot.kt` with smooth Material motion transitions (`androidx.compose.animation.*`):
- **Push / Detail Screens (`enterTransition` / `exitTransition`):**
  - `enterTransition`: `slideInHorizontally(initialOffsetX = { it / 5 }, animationSpec = tween(280, easing = FastOutSlowInEasing)) + fadeIn(tween(240))`
  - `exitTransition`: `slideOutHorizontally(targetOffsetX = { -it / 6 }, animationSpec = tween(240)) + fadeOut(tween(180))`
  - `popEnterTransition`: `slideInHorizontally(initialOffsetX = { -it / 6 }, animationSpec = tween(260, easing = FastOutSlowInEasing)) + fadeIn(tween(220))`
  - `popExitTransition`: `slideOutHorizontally(targetOffsetX = { it / 5 }, animationSpec = tween(240)) + fadeOut(tween(180))`
- **Bottom-Tab Switches:** Cross-fade (`fadeIn(tween(220)) + scaleIn(initialScale = 0.985f, tween(220))` / `fadeOut(tween(160))`) for a crisp native feel.

### B. Micro-Animations
- **Home Hero Toggle:** `AnimatedContent` with `fadeIn + slideInVertically` when alternating every 5 seconds between **Platform Overview** and **{State} Insights**.
- **Onboarding Progress Bar:** `animateFloatAsState` for the gold progress bar (`3 of 3 complete`).
- **Card Press Feedback:** Subtle scale/elevation state on property cards and onboarding stage rows.

---

## 3. Navigation & Combining Dashboard + Profile (`OpenBidRoot.kt`)

### A. 3-Tab Bottom Navigation Bar
Remove the separate `Dashboard` tab from the bottom bar so there are **3 clean tabs**:
1. **`Properties`** (`Routes.PROPERTIES`) — **Default landing screen after login**
2. **`Home`** (`Routes.HOME`) — Non-scrollable fixed-viewport Regional Spotlight & Benchmarks
3. **`Profile`** (`Routes.PROFILE`) — **Unified Profile + Dashboard**

- Active tab indicator: Pill-shaped `#0D3B30` (`Brand.Primary`) background with white icon and bold `#0D3B30` label below.
- Backwards-compatibility: Keep `Routes.DASHBOARD` registered in `NavHost` pointing to `ProfileScreen(navController)` (or redirecting via `navigateToTab(Routes.PROFILE)`) so any existing deep links or `openWebPath("/dashboard")` calls continue to work seamlessly.

---

## 4. Unified `ProfileScreen.kt` (Profile + Dashboard Combined)

Combine `DashboardScreen.kt` and `ProfileScreen.kt` into one clean, scrollable `ProfileScreen.kt` following the exact visual order of the mockup:

1. **Identity Header Card:**
   - Circular `#0D3B30` avatar with user initials (e.g. `HB`)
   - Full legal name (`Harish Buyer 1`), single-line email (`maxLines = 1, overflow = TextOverflow.Ellipsis`)
   - Role pill (`Buyer` / `Seller`) + `Verified` mint badge
   - Compact **Onboarding Progress Bar** (`3 of 3 complete` in gold `#D97706` inside a subtle emerald strip)
2. **Redesigned Onboarding Stages (`ProfileScreen.kt`):**
   - Replace the plain 3-row list with a **corporate-grade Onboarding Stepper / Card Layout**:
     - If incomplete: highlighted **Next Action** banner with primary `#0D3B30` CTA button.
     - **3 Elevated Step Cards (or Visual Timeline Stepper)** with numbered step badges (`01`, `02`, `03`), vertical/horizontal progress connector, crisp icon, `Done` / `Action needed` status pill, subtitle, and chevron (`>`):
       - `01` **Government ID Verification** → `Routes.IDENTITY`
       - `02` **Buyer / Seller Questionnaire** → `Routes.BUYER` / `Routes.SELLER`
       - `03` **Preferred US Location** → `Routes.LOCATION`
3. **Account Summary Card (Collapsed by Default):**
   - Render **Account summary** as a collapsible card **collapsed by default** (`expanded = false`), showing a clean header row (`Account summary` + expand/collapse chevron).
   - Tapping expands smoothly via `AnimatedVisibility` to reveal: Email verified (`Verified`), Account type (`Buyer` / `Seller`), Enrolled state, Roles, ID verification (`Verified`).
4. **Signed Agreement Card (Enabled Only When Signed):**
   - Document icon + `Executed Buyer/Seller agreement · PDF`
   - Full-width `#0D3B30` button: **`Download / View Agreement PDF`**
   - **Gating rule:** Enable the button **only if the user has a signed agreement** (`buyer_agreement?.accepted == true || seller_agreement?.accepted == true || pdf_path != null`). If no agreement is signed yet, keep the button **disabled** (`enabled = false`) with a muted note: `"No signed agreement on file yet."`
   - Helper caption when enabled: `Saved to your phone's Downloads/OpenBid folder and opened automatically.`
5. **Sign Out at Top Bar:**
   - Place **Sign out** as a clean icon button in the **Top App Bar** (with a `"Sign out?"` confirmation dialog) rather than at the bottom of Profile.
6. *(Do NOT show the old `Offline data` card — keep Room caching & sync running silently in the background.)*

---

## 5. Matching Neat & Clean Login & Auth UI (`AuthScreens.kt`, `AgentOnboardingScreen.kt`, `RegisterScreen.kt`, `SetPasswordScreen.kt`)

Redesign the Login and Auth screens to match the exact **Deep Forest Emerald + Warm Gold + Crisp White** corporate style:
1. **`AuthFrame` Header:**
   - Compact `#0A2E26` deep emerald hero banner (`rounded-22.dp`) with gold pill eyebrow (`OPENBID · VERIFIED MARKETPLACE`), crisp white title (`Sign in to OpenBid`), and soft mint-white subtitle (`#D1FAE5`).
2. **Clean White Form Card (`#FFFFFF`, `1.dp` `#E2E8F0` border):**
   - Sleek segmented pill toggle for **`Password` | `First-Time OTP`** (active tab `#0D3B30` white text, inactive transparent).
   - Clean `14.dp` rounded `OutlinedTextField` inputs with subtle `#CBD5E1` borders and `#0D3B30` focus ring.
   - Primary CTA button in `#0D3B30` (`Sign in →` / `Verify OTP & Continue →`).
   - Secondary CTA button for **`Fast-Track with Government ID (AI Agent)`** in warm cream (`#F5E6C4`) or clean emerald outline (`#0D3B30`).
   - Subtle text link below: `"Prefer the standard form? Create an account manually"`.
3. **Post-Login Destination:**
   - Signing in (Password, First-Time OTP, or after Set Password) always lands directly on **`Routes.PROPERTIES`**.

---

## 6. Non-Scrollable `HomeScreen.kt` & `PropertiesScreen.kt` Polish
- **`HomeScreen.kt`:** Fits within a single phone viewport (no vertical scroll):
  - Top region pill (`Personalized for Austin, MD`) + refresh icon
  - Segmented toggle (`Platform Overview` | `{State} Insights`)
  - Hero card with background photo, dark emerald scrim, headline, and warm cream **`Explore {State} Properties →`** CTA (`Routes.PROPERTIES`)
  - 2-column (or swipeable horizontal) **Market Benchmarks** cards (`Estimated Home Value`, `Market Appreciation`)
  - 2 bottom quick-action tiles: **Browse Properties** (`Routes.PROPERTIES`) and **Profile & Onboarding** (`Routes.PROFILE`)
- **`PropertiesScreen.kt`:**
  - Search bar + filter icon + horizontal filter chips (`Single-family`, `Condo`, `Land`, `Commercial`) with `#0D3B30` active chip
  - Rich property cards with `DEMO` + `Live auction` badges, distance badge (`2003.7 mi away`), bold `$315,000` starting bid, `Single-family home` chip, `beds · baths · sqft`, and match chips (`Preferred property type`, `Within USD budget`).

---

## 7. Verification Checklist
1. **Login UI:** Matches the clean Deep Emerald & Warm Cream corporate design; supports **Password**, **First-Time OTP**, and **Fast-Track AI Onboarding**; lands directly on **`Properties`**.
2. **Transitions:** Navigating between tabs and into Property Detail / Onboarding screens plays smooth slide + fade animations.
3. **Unified `Profile` Tab:** Bottom bar has 3 tabs (`Properties`, `Home`, `Profile`); `Profile` displays both the Dashboard onboarding stages/progress and Account Summary + Signed Agreement PDF download + Sign Out.
4. **`Home` Tab:** Fits cleanly on one phone screen without vertical scrolling.
5. **Build:** `.\gradlew.bat assembleDebug` compiles cleanly with zero errors.
