# OpenBid — AI Document-First Onboarding Agent & Mock Stripe Verification Specification

> **Purpose:** Implementation & testing blueprint for adding an **AI Document-First Onboarding Agent** to the existing OpenBid web application (`TanStack Start` + `Supabase` + `Brevo`), **without modifying or breaking any existing registration, login, questionnaire, or admin workflows**.

---

## 1. Non-Disruptive Integration Rules
1. **Do NOT replace or alter existing routes:** Keep `/login`, `/register`, `/verify-email`, `/dashboard`, `/onboarding/*`, `/properties`, and `/admin` functioning exactly as they do today.
2. **Additive Routes & Tables Only:**
   - New public entry route: `/agent-onboarding` (linked from `/register` and `/login` as *"Fast-Track with Government ID (AI Agent)"*).
   - New first-time password route: `/set-password` (for OTP-approved users setting their permanent password).
   - New database tables in a new SQL script (e.g., `database/006_ai_onboarding_agent.sql`).
3. **Server-Only Secrets:** Keep `SUPABASE_SERVICE_ROLE_KEY`, `BREVO_API_KEY`, and `LOVABLE_API_KEY` strictly on the server inside `src/lib/server-actions.ts`.

---

## 2. End-to-End User & Admin Flow

```text
[1] User uploads Government ID on /agent-onboarding
         │
         ▼
[2] Server AI Agent extracts fields from ID image (OCR / Vision)
    + verifies against `mock_stripe_identity_records` (5 seeded DB records)
         │
         ▼
[3] Preview & Edit Screen:
    - Shows every field prefilled by AI + Mock Stripe DB with an "AI Prefilled" badge
    - Auto-fills Location (State, City, ZIP) from ID / Mock Stripe DB
    - User manually enters Email ID (+ any missing fields) & edits if needed
    - Submits application for Admin Review (status = 'pending_admin_approval')
         │
         ▼
[4] Admin Console (/admin -> "AI Onboarding Queue" tab):
    - Admin inspects uploaded ID, AI-extracted fields, and Mock Stripe match
    - Admin clicks "Approve"
         │
         ▼
[5] Server creates/links Auth user & sends 6-digit OTP via Brevo email
         │
         ▼
[6] User logs in with Email + OTP (first-time login)
    - Redirected directly to /set-password
    - Sets permanent password (clears `must_set_password` flag)
    - Subsequent logins use standard /login (Email + Password)
         │
         ▼
[7] User completes manual Preferences (Buyer/Seller Questionnaire) in Dashboard
    (Location is already auto-populated from ID / Mock Stripe DB)
```

---

## 3. Database Schema (`database/006_ai_onboarding_agent.sql`)

### A. `public.mock_stripe_identity_records` (5 Seeded Mock Records)
Simulates a Stripe Identity verification database for testing:
- `id` (`uuid`, PK)
- `full_legal_name` (`text`, not null)
- `date_of_birth` (`date`, not null)
- `document_type` (`text`: `'us_drivers_license' | 'us_state_id' | 'us_passport'`)
- `document_number` (`text`, not null)
- `address_line` (`text`, not null)
- `city` (`text`, not null)
- `state_code` (`text`, not null)
- `zip_code` (`text`, not null)
- `stripe_verification_status` (`text`: `'verified' | 'requires_review'`)
- `stripe_reference_id` (`text`, e.g., `'vs_mock_ca_001'`)
- `created_at` (`timestamptz`)

#### 5 Recommended Seed Records (California & Multi-State)
1. **Elena Rostova** · DOB `1990-04-15` · DL `D9482710` · `742 Evergreen Terrace, Los Angeles, CA 90012` · `verified` (`vs_mock_ca_001`)
2. **Marcus Vance** · DOB `1985-11-22` · DL `F3829104` · `1280 Market St, San Francisco, CA 94102` · `verified` (`vs_mock_ca_002`)
3. **Priya Nair** · DOB `1993-07-08` · DL `C7741290` · `415 Broadway, San Diego, CA 92101` · `verified` (`vs_mock_ca_003`)
4. **David Kim** · DOB `1988-02-19` · State ID `S5519083` · `910 Capitol Mall, Sacramento, CA 95814` · `verified` (`vs_mock_ca_004`)
5. **Sofia Alvarez** · DOB `1995-09-30` · DL `B1194028` · `200 E Santa Clara St, San Jose, CA 95113` · `requires_review` (`vs_mock_ca_005`)

### B. `public.ai_onboarding_applications`
Stores each user's document-first submission before/after admin approval:
- `id` (`uuid`, PK)
- `email` (`text`, not null)
- `account_type` (`text`: `'buyer' | 'seller'`)
- `document_type` (`text`, not null)
- `storage_path` (`text`, not null — private `identity-documents` bucket)
- `ai_extracted_json` (`jsonb`, not null — raw fields extracted from ID)
- `ai_prefilled_fields` (`text[]`, not null — field keys marked `AI Prefilled`)
- `mock_stripe_record_id` (`uuid`, nullable FK → `mock_stripe_identity_records`)
- `stripe_match_status` (`text`: `'matched' | 'partial_match' | 'no_match'`)
- `submitted_full_name` (`text`, not null)
- `submitted_dob` (`date`)
- `submitted_document_number` (`text`)
- `submitted_address` (`text`)
- `submitted_city` (`text`)
- `submitted_state_code` (`text`)
- `submitted_zip_code` (`text`)
- `status` (`text`: `'pending_admin_approval' | 'approved' | 'rejected'`)
- `reviewed_by` (`uuid`, nullable)
- `reviewed_at` (`timestamptz`, nullable)
- `rejection_reason` (`text`, nullable)
- `auth_user_id` (`uuid`, nullable — populated upon admin approval)
- `created_at`, `updated_at` (`timestamptz`)

### C. First-Time Password Flag
Store `must_set_password: true` inside `auth.users.user_metadata` (and/or `profiles.preferences.must_set_password`) when the admin approves an AI-onboarded user. Clear it once they submit `/set-password`.

---

## 4. Server Actions (`src/lib/server-actions.ts`)

1. **`extractAndVerifyIdDocumentFn`** (`POST`, `FormData` with ID image):
   - Validates image MIME/magic bytes (`JPEG`, `PNG`, `WebP`, max 10 MB).
   - Uploads image to private `identity-documents/agent-onboarding/{uuid}/front.{ext}`.
   - Calls vision/AI extraction (using Lovable AI gateway with `LOVABLE_API_KEY` on server) to return strict JSON:
     `{ fullLegalName, dateOfBirth, documentType, documentNumber, addressLine, city, stateCode, zipCode }`.
   - Queries `mock_stripe_identity_records` by `document_number` (or normalized `full_legal_name` + `date_of_birth`) and merges verified fields.
   - Returns `{ storagePath, extractedFields, prefilledFieldKeys, stripeMatchStatus, mockStripeRecordId }`.

2. **`submitAiOnboardingApplicationFn`** (`POST`):
   - Validates email, accountType, and user-reviewed/edited fields.
   - Inserts row into `ai_onboarding_applications` with `status = 'pending_admin_approval'`.

3. **`adminApproveAiOnboardingFn`** (`POST`, Admin-only):
   - Verifies caller has `admin` or `super_admin` role.
   - Creates the Supabase Auth user via `adminClient.auth.admin.createUser({ email, email_confirm: true, user_metadata: { must_set_password: true, full_legal_name, state_code } })` (with a random temporary internal password the user never sees).
   - Inserts/updates `profiles`, `user_roles`, `identity_submissions` (`status = 'verified'`), and auto-populates `user_locations` (`state_code`, `city`, `zip_code`, `entry_mode = 'manual'`, `location_confirmed = true`) from the approved ID / Mock Stripe DB.
   - Generates a 6-digit OTP via `adminClient.auth.admin.generateLink({ type: 'magiclink', email })` (or custom OTP stored hashed with 15-min expiry) and sends it via **Brevo REST API**.
   - Updates `ai_onboarding_applications.status = 'approved'`.

4. **`verifyFirstTimeOtpAndRedirectFn` & `completeFirstTimePasswordFn`**:
   - Verifies the 6-digit OTP, creates a session, detects `must_set_password === true`, and routes directly to `/set-password`.
   - On `/set-password`, updates the user's password via `supabase.auth.updateUser({ password })` and sets `must_set_password = false`.

---

## 5. Frontend UI Requirements

1. **Upload & AI Preview (`/agent-onboarding`)**:
   - Step 1: Dropzone / camera upload for Government ID.
   - Step 2: Loading state (*"AI Agent is reading your ID & verifying against Stripe Identity..."*).
   - Step 3: **AI Prefilled Preview Form**:
     - Every auto-filled field displays a distinct **`AI Prefilled`** pill badge.
     - Shows Mock Stripe verification status badge (`Matched: vs_mock_ca_001`).
     - All prefilled fields remain **editable** by the user.
     - **Email ID** and **Account Role (Buyer / Seller)** are entered manually.
     - **Location** (State, City, ZIP) is auto-filled from the ID/DB.
   - Step 4: Confirmation screen (*"Submitted for Admin Approval. Once approved, you will receive a 6-digit OTP by email for your first-time login."*).

2. **Admin Console (`/admin` → `AI Onboarding` Tab)**:
   - Lists `pending_admin_approval` applications.
   - Shows uploaded ID image (via short-lived signed URL), AI-extracted fields, Mock Stripe DB match, and **Approve & Send OTP** / **Reject** buttons.

3. **First-Time OTP Login & Password Creation (`/set-password`)**:
   - Existing `/login` remains untouched. Add a *"First-time OTP Login (Admin Approved)"* link or tab.
   - After OTP verification, if `must_set_password` is `true`, redirect immediately to `/set-password`.
   - After saving the password, redirect to `/dashboard` (where Location is already complete and manual Buyer/Seller Preferences can be filled).

---

## 6. How to Run & Test (Step-by-Step Checklist)

1. **Run SQL Migration:** Execute `database/006_ai_onboarding_agent.sql` in Supabase SQL Editor to create `mock_stripe_identity_records` (with the 5 mock records) and `ai_onboarding_applications`.
2. **Verify Env Vars:** Ensure `SUPABASE_SERVICE_ROLE_KEY`, `BREVO_API_KEY`, and `LOVABLE_API_KEY` are set in `.env` (and Render Environment).
3. **Generate Mock ID Image:** Use the ChatGPT prompt in Section 7 below to create a test image matching Record #1 (`Elena Rostova`, `D9482710`, `CA`).
4. **Test Happy Path:**
   - Open `/agent-onboarding` and upload the mock ID image.
   - Verify the AI extracts **Elena Rostova**, **D9482710**, **Los Angeles, CA 90012**, matches `vs_mock_ca_001`, and marks fields with **`AI Prefilled`**.
   - Enter your real test email address, edit any field if desired, and submit.
   - Sign in as Admin on `/admin` → **AI Onboarding** tab → inspect the ID and click **Approve & Send OTP**.
   - Check your email inbox for the 6-digit Brevo OTP.
   - Use First-Time OTP Login → verify you are redirected directly to `/set-password`.
   - Create a password → verify redirect to `/dashboard` with ID Verified & Location auto-populated, and Questionnaires ready for manual entry.
   - Sign out and sign back in via standard `/login` using your email + newly created password.
5. **Regression Check:** Verify existing `/register`, `/login`, `/dashboard`, and `/properties` still work identically for standard users.

---

## 7. ChatGPT Prompt to Generate a Mock Government ID for Testing

Copy and paste this prompt into ChatGPT (with image generation enabled) to create a safe, clearly-marked mock ID that matches **Seed Record #1**:

> **Prompt:**
> Generate a clean, high-resolution flat-lay image of a **fictional sample U.S. California Driver's License card** for software UI & OCR testing.
> Include a small **"SAMPLE / MOCK ID FOR TESTING"** watermark in the corner so it is clearly fictional.
> Print the following exact, crisp, legible text on the card:
> - Header: **CALIFORNIA — DRIVER LICENSE (SAMPLE)**
> - DL Number: **D9482710**
> - Full Name: **ELENA ROSTOVA**
> - Date of Birth: **04/15/1990**
> - Address: **742 EVERGREEN TERRACE, LOS ANGELES, CA 90012**
> - Issue Date: **01/10/2023** · Expiration Date: **04/15/2028**
> - Include a realistic illustrated/AI portrait headshot on the left side, clean blue/gold California-inspired card styling, and high-contrast dark text on a light background so OCR can read every field accurately.
