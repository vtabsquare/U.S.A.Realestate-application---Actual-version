# OpenBid Android — Corporate-Grade Mobile UI Redesign Specification

## 1. Design Philosophy
Transform the Android application from a scrollable web-like layout into a **crisp, corporate-grade native mobile experience** built for institutional U.S. real estate auction discovery:
- **Zero-Clutter Viewports:** Primary screens fit naturally on a phone screen without endless vertical scrolling.
- **Action-First Navigation:** Authenticated users land directly on **Properties** (live inventory & matching) rather than marketing pages.
- **High-Trust Visual Hierarchy:** Deep royal-violet institutional headers (`#1A0B3B` → `#4C1D95`), crisp white elevated cards (`20dp`–`22dp` radius), subtle hairline borders (`#E2E8F0`), and clear status badges (`Verified`, `Active`, `DEMO`).
- **Thumb-Reachable Ergonomics:** Primary CTAs positioned in the lower third; 48dp+ touch targets across all buttons, chips, and bottom tabs.

---

## 2. Information Architecture & Landing Flow

```text
App Launch
  ├── Not Signed In ──▶ Institutional Login Screen (Password | First-Time OTP)
  │                       ├── Fast-Track with Government ID (AI Agent)
  │                       └── Standard Registration (optional)
  │
  └── Signed In ──────▶ Properties Tab (Direct Landing Destination)
                          ├── Home (Non-scrollable Regional Spotlight & Quick Actions)
                          ├── Dashboard (Onboarding Progress & Stage Cards)
                          ├── Properties (Search, Filter & Inspect Listings)
                          └── Profile (Account Details, Signed Agreement PDF, Sign Out)
```

---

## 3. Screen-by-Screen Corporate Redesign

### A. Login & Onboarding (`AuthScreens.kt`, `AgentOnboardingScreen.kt`, `SetPasswordScreen.kt`)
- **Brand Header Card:** Compact gradient hero (`#1A0B3B` → `#4C1D95`) with eyebrow pill, bold headline, and concise subtitle.
- **Elevated Form Card:** White rounded surface (`22dp`) with **Password | First-Time OTP** segmented control, clean outlined inputs, and full-width primary CTA.
- **Primary Registration:** **Fast-Track with Government ID (AI Agent)** prominent button; manual registration tucked neatly below as a secondary text action.

### B. Home Tab (`HomeScreen.kt`) — Non-Scrollable App Layout
- **No vertical scrolling clutter:** Fits cleanly within a single phone viewport above the bottom navigation bar.
- **Top Regional Spotlight Card:** Alternates smoothly every **5 seconds** between **Platform Overview** and **{State} Market & Stats** (showing the 2 primary verified benchmarks + source attribution).
- **2-Column Quick Action Tiles:**
  - **Browse Properties** → `Routes.PROPERTIES`
  - **My Dashboard** → `Routes.DASHBOARD`
- **Compact Regional Fact Pill:** Single highlighted regional market insight at the bottom.

### C. Properties Tab (`PropertiesScreen.kt`) — Primary Post-Login Workspace
- **Pinned Search & Filter Header:** Instant search bar + horizontal filter chips (`All`, `Single-family`, `Condo`, `Land`, etc.).
- **High-Contrast Listing Cards:** 16:9 property imagery, `State · Status` overlay pill, `DEMO` badge, crisp USD starting bid, and bed/bath/sqft specs.

### D. Dashboard Tab (`DashboardScreen.kt`)
- **Compact Welcome Banner:** User name, role pill, and verification status badge.
- **Next-Step Action Card:** Single clear CTA based on current onboarding stage.
- **Clean 3-Stage Progress List:** ID Verification, Questionnaire, and Preferred US Location with tap-to-open chevrons.

### E. Profile Tab (`ProfileScreen.kt`)
- **Focused & Clean:**
  1. **Account Card:** Full legal name, email, verified status, account type, enrolled state, and ID verification badge.
  2. **Signed Agreement Card:** Direct **Download Agreement PDF** button (powered by `/api/mobile/agreement-pdf`).
  3. **Sign Out Action:** Clean outlined button at the bottom.
- **Removed:** Technical/developer **Offline data** diagnostics card removed from the end-user Profile screen.
