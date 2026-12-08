# OpenBid Implementation Specification (Handoff for Codex / Claude Code)

> **Purpose:** Implement four targeted enhancements in the OpenBid TanStack Start + React 19 + Supabase + Brevo codebase **without breaking any existing functionality** (Brevo OTP signup/verify/reset, Signed Agreement PDF generation/download/admin delivery, Government ID manual review, linear onboarding stages, Admin portal, Android Capacitor APK, or existing test suites).

---

## Non-Negotiable Guardrails (Read First)

1. **Follow `AGENTS.md` strictly:**
   - Keep shared signup/login validation schemas in `src/lib/auth-form-schemas.ts`.
   - **Do NOT add or edit files in `supabase/migrations/` or `drizzle/`** (database schema is managed in Lovable/Supabase). Persist new user registration attributes (`state_code`, agreements) in `auth.users` `user_metadata` and `public.profiles.preferences` (`jsonb`, which already exists in live Supabase `public.profiles`).
   - Do not commit secrets or prefix server secrets with `VITE_`.
2. **Preserve existing features & backward compatibility:**
   - Keep `registrationSchema` in `src/lib/auth-form-schemas.ts` working if still referenced by `src/test/auth-form-schemas.test.ts` (or update tests cleanly if `both` is intentionally removed from `registrationSchema`—see Requirement 3).
   - Keep existing `AgreementSignature` (`Type` / `Draw` / `Clear`), `generateSignedAgreementsPdfBytes` (`src/lib/agreement-pdf.ts`), Brevo PDF attachments, Supabase Storage `identity-documents/signed-agreements/...`, local PDF download on registration, `/profile` PDF re-download, and `/admin` **Signed Agreements** tab fully working.
   - Keep TypeScript strict flags satisfied (`tsconfig.json`: `strict: true`, `noPropertyAccessFromIndexSignature: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`).
3. **Verification gate after all edits:**
   - `npx tsc --noEmit` must exit `0`.
   - `npm test -- --run` must pass all tests.
   - `npm run build` must succeed cleanly.

---

## Requirement 1: Enrollment of Buyer/Seller by US State & State-Scoped Property Visibility

### Goal
During registration, every Buyer or Seller must select which **US state** they belong to. Once logged in, property discovery must show **only properties located in that user's enrolled US state** (without breaking Admin unrestricted browsing or existing onboarding stages).

### Exact Files to Inspect & Update
- `src/lib/us-states.ts` — already exports `US_STATES` (`{ code, name, lat, lng }[]`).
- `src/lib/auth-form-schemas.ts` — add `stateCode` validation against `US_STATES.map((s) => s.code)`.
- `src/types/database.ts` — extend `ProfilePreferences` / `Profile.preferences` typing with `state_code?: string | undefined;`.
- `src/lib/server-actions.ts` (`registerWithBrevoServerFn`):
  - Add `stateCode: string` to `.inputValidator(...)`.
  - Validate on server that `stateCode` is a valid 2-letter US state code from `US_STATES`.
  - Save `state_code: cleanStateCode` in `adminClient.auth.admin.generateLink` `options.data` (`user_metadata`) **and** inside `public.profiles.preferences`:
    ```ts
    preferences: {
      state_code: cleanStateCode,
      agreements,
    }
    ```
  - Include `Enrolled State: ${cleanStateCode}` in the Brevo verification/admin notification emails and in `AgreementPdfInput` (optional line in `src/lib/agreement-pdf.ts`).
- `src/routes/register.tsx`:
  - Add a required `<select id="stateCode" name="stateCode">` populated from `US_STATES` (`AL` through `WY` + `DC`), showing `"${state.name} (${state.code})"`.
  - Pass `stateCode` into `registrationWithAgreementsSchema` and `registerWithBrevoServerFn`.
- `src/routes/onboarding/location.tsx` & `src/routes/onboarding/seller.tsx`:
  - Pre-populate default `stateCode` (`location.tsx`) and `operatingStates` (`seller.tsx`) from `profile?.preferences?.state_code` when no saved record exists yet, so onboarding defaults match the user's enrolled state.
- `src/routes/properties/index.tsx` & `src/routes/properties/$propertyId.tsx`:
  - Read `enrolledStateCode = profile?.preferences?.state_code ?? null` from `useAuth()`.
  - For non-admin users (`!isAdmin && enrolledStateCode`):
    - Filter loaded `properties` strictly to `p.state_code === enrolledStateCode` **before** passing into `filterAndRankProperties(...)`.
    - Lock or default the State filter UI to `enrolledStateCode` with a clear indicator badge (e.g., `"Showing properties in your enrolled state: TX"`).
    - Do **not** allow switching to `"ALL"` or another state to bypass state enrollment for non-admin users.
    - Keep `isAdmin` unrestricted so admins/reviewers can still inspect all states.
  - In `src/routes/properties/$propertyId.tsx`:
    - If `!isAdmin && enrolledStateCode && property.state_code !== enrolledStateCode`, render an access-restricted card explaining that the property is outside the account's enrolled state (`enrolledStateCode`) with a link back to `/properties`.
  - Ensure a helpful empty state appears on `/properties` if the user's enrolled state currently has 0 sample listings.

---

## Requirement 2: Move Separate Buyer / Seller Agreements to a Dedicated Section

### Goal
Currently, the Buyer/Seller Agreement + E-Signature card renders inline inside the main registration form in `src/routes/register.tsx` right above Terms & Conditions. Move it into its **own dedicated section / step** so account credentials and binding legal agreement signing are cleanly separated.

### Recommended Implementation (`src/routes/register.tsx`)
Implement a **2-step flow inside `/register`** (`step: "account" | "agreement"`), keeping the single `/register` URL so existing links, redirects, and tests remain intact:

1. **Step 1 — Account Enrollment (`step === "account"`):**
   - Step indicator: `01 / 04` (or `Step 1A: Account Details`).
   - Fields:
     - Full legal name (`fullName`)
     - Email address (`email`)
     - Role (`Buyer` or `Seller` — see Requirement 3)
     - Enrolled US State (`stateCode` — see Requirement 1)
     - Create password & Confirm password
     - Terms and Conditions + Privacy Policy checkboxes
   - Primary button: **`Continue to Agreement →`**
   - On click, validate Step 1 fields (name, email, role, US state, passwords, Terms, Privacy). Only advance to `step = "agreement"` when Step 1 is valid.

2. **Step 2 — Dedicated Role Agreement & E-Signature Section (`step === "agreement"`):**
   - Display a focused, dedicated section header:
     - For `buyer`: **Buyer Auction Purchase Agreement** (`Obligation to buy any property won via bidding`).
     - For `seller`: **Seller Auction Sale & Exclusivity Agreement** (`Obligation to sell to the winning bidder and prohibition on selling apart outside the auction`).
   - Render the agreement clauses box, required acceptance checkbox, and `AgreementSignature` (`Type` / `Draw` / `Clear`) component (`src/components/agreement-signature.tsx`).
   - Provide a secondary **`← Back to Account Details`** button (preserving all Step 1 form values in React state!) and primary **`Sign & Complete Registration →`** submit button.
   - On submit:
     - Validate the full payload with `registrationWithAgreementsSchema`.
     - Call `registerWithBrevoServerFn` (which generates the PDF, stores it in Supabase Storage, emails the PDF to Admin accounts + user, and returns `{ pdfBase64, pdfFileName }`).
     - Trigger local PDF download via `downloadPdfFromBase64(...)`, then navigate to `/verify-email`.

---

## Requirement 3: Remove the "Both" Role Option (Separate Email & Password Required per Role)

### Goal
Remove `"Both"` from account registration. A user must register as either **Buyer** or **Seller**. If a Seller wants to log in as a Buyer (or vice versa), they must register and log in using a **separate email address and password**.

### Exact Files to Update
- `src/routes/register.tsx`:
  - Change `accountType` state type from `"buyer" | "seller" | "both"` to `"buyer" | "seller"`.
  - Render only two role cards in a 2-column grid (`grid-template-columns: repeat(2, minmax(0, 1fr))` in `src/styles.css` or Tailwind `grid-cols-2`):
    - `["buyer", "Buyer"]`
    - `["seller", "Seller"]`
  - Add helper note directly below the radio cards:
    - *"Each OpenBid account is dedicated to one role (Buyer or Seller). To participate as both, register separately using a different email address."*
  - Remove `showBoth` / dual-agreement rendering from the registration flow (only Buyer OR Seller agreement renders based on `accountType`).
- `src/lib/auth-form-schemas.ts`:
  - Update `accountType` enum in `registrationBaseShape` to `z.enum(["buyer", "seller"], { error: "Choose Buyer or Seller." })`.
  - Update `registrationWithAgreementsSchema` `.superRefine` to check `"buyer"` vs `"seller"` (no `"both"` branch needed for new registrations).
  - *Note:* Check `src/test/auth-form-schemas.test.ts` and `src/test/registration-agreements.test.ts`: update any test case that previously tested `"both"` so tests assert that `"both"` is **rejected** at registration!
- `src/lib/server-actions.ts` (`registerWithBrevoServerFn`):
  - Narrow `accountType` input type to `"buyer" | "seller"` and reject any `"both"` payload with a clear error: `"Please register as either Buyer or Seller. Use a separate email address to create an account for the other role."`
- **Backward Compatibility for Existing DB Rows:**
  - Keep `AccountType = "buyer" | "seller" | "both"` in `src/types/database.ts` (or keep `isBuyerCapable` / `isSellerCapable` logic in `src/lib/auth-context.tsx` intact) so any pre-existing `"both"` account already in Supabase continues to work without crashing.

---

## Requirement 4: Show Live Image Preview of Uploaded Government ID Documents

### Goal
In `src/routes/onboarding/identity.tsx` (**2. Upload required document image(s)**), show an immediate visual **image preview** of each selected file (Front of Driver's License, Back of Driver's License, Passport Identity Page, etc.) instead of showing only the filename and file size.

### Exact Implementation (`src/routes/onboarding/identity.tsx`)
1. **Track object URLs cleanly:**
   - Add state: `const [previewsBySide, setPreviewsBySide] = useState<Partial<Record<IdDocumentSide, string>>>({});`
   - In `handleFileChange(side, file)`:
     - Keep existing MIME (`ALLOWED_ID_MIME_TYPES`: JPEG, PNG, WebP) and 10 MB size checks.
     - Revoke any previous preview URL for that `side` (`URL.revokeObjectURL(prev[side])`) before creating the new `URL.createObjectURL(file)`.
   - Add a `handleRemoveFile(side, event)` helper (`event.preventDefault(); event.stopPropagation();`) that revokes the object URL and clears both `filesBySide[side]` and `previewsBySide[side]`.
   - Add a cleanup `useEffect` on unmount (or ref tracking active URLs) that revokes all remaining object URLs on unmount and when `handleSubmit` resets `filesBySide`.
   - Also clear/revoke previews when `documentType` changes (since required sides can change, e.g. Driver's License front/back vs US Passport `identity_page`).
2. **Render Preview Inside Each Upload Card:**
   - When `previewsBySide[sideSpec.side]` exists:
     - Show an `<img>` preview (`src={previewUrl}`, `alt={`${sideSpec.label} preview`}`, `className="max-h-44 w-full rounded-lg border border-border bg-white object-contain"`).
     - Show filename + KB size below the preview.
     - Show action buttons: **`Replace image`** (triggers the `<label>` file input) and **`Remove`** (`type="button"` calling `handleRemoveFile`).
   - When no file is selected yet:
     - Keep the existing dashed dropzone prompt (`Tap to take photo or choose JPEG/PNG/WebP (max 10 MB)`).
3. **Do NOT alter `submitIdentityServerFn`:**
   - Keep `FormData` upload to private `identity-documents` bucket, `attestationConfirmed`, and admin manual review queue untouched.

---

## Suggested Execution Checklist for Codex / Claude Code

1. Read `AGENTS.md`, `src/lib/auth-form-schemas.ts`, `src/routes/register.tsx`, `src/routes/properties/index.tsx`, `src/routes/properties/$propertyId.tsx`, `src/routes/onboarding/identity.tsx`, `src/routes/admin.tsx`, and `src/lib/server-actions.ts`.
2. Implement **Requirement 3** (`buyer` | `seller` only, remove `both` from registration UI/schema/server validator) + **Requirement 1** (US `stateCode` on registration + `preferences.state_code` persistence + strict non-admin property filtering by enrolled state).
3. Implement **Requirement 2** (move Buyer / Seller Agreement & E-Signature into Step 2 dedicated section inside `/register`, preserving Step 1 state, PDF generation, Admin email/portal delivery, and local PDF download).
4. Implement **Requirement 4** (live image preview + Replace/Remove controls in `src/routes/onboarding/identity.tsx` with proper `URL.revokeObjectURL` cleanup).
5. Implement **Requirement 5** (Admin ID Document Download button + server-side signed download / blob endpoint in `src/routes/admin.tsx` & `src/lib/server-actions.ts`).
6. Implement **Requirement 6** (deduplicate `list_admins`, revoke all non-`vtabadmin@vtab.com` admin roles, and provide cleanup script/operation keeping only `vtabadmin@vtab.com`).
7. Implement **Requirement 7** (Admin **Users** management tab: list all users, create new Buyer/Seller user, and delete/remove user accounts with self-deletion guard on `vtabadmin@vtab.com`).
8. Update unit tests in `src/test/auth-form-schemas.test.ts`, `src/test/registration-agreements.test.ts`, and `src/test/property-matching.test.ts` (verify `both` is rejected, `stateCode` is validated, and state filtering works).
9. Run verification:
   - `npx tsc --noEmit`
   - `npm test -- --run`
   - `npm run build`

---

## Requirement 5: Download Submitted ID Documents in Admin Panel

### Goal
In `src/routes/admin.tsx` (**Identity Review Queue -> Submitted Document Images**), administrators currently only see `Load Short-Lived Image (60s)` and `Refresh 60s signed URL`. Add a **Download Document** button so the admin can save any submitted ID image (`front`, `back`, `identity_page`) directly to their local machine.

### Exact Implementation
- `src/lib/server-actions.ts`:
  - Update `adminGetDocumentUrlServerFn` (or add `download?: boolean | undefined` to its `.inputValidator` or a dedicated `adminDownloadDocumentServerFn`):
    - Option A (cleanest, avoids cross-origin `download` attribute restrictions): Add `adminDownloadDocumentServerFn({ accessToken, documentId })` which verifies `admin` / `super_admin` role, fetches `storage_path` and `mime_type` from `identity_documents`, downloads the file bytes from `adminClient.storage.from("identity-documents").download(doc.storage_path)`, and returns `{ fileBase64, fileName, mimeType }` (e.g., `applicant-front.png`).
    - Option B: Also support `createSignedUrl(doc.storage_path, 60, { download: filename })` if using signed URLs. Returning base64 + triggering a `Blob` download on the client guarantees an instant local file save without pop-up blockers.
- `src/routes/admin.tsx`:
  - Under each document card in **Submitted Document Images**, add a **`Download`** button (`<Download className="h-3.5 w-3.5" /> Download`) next to `Refresh 60s signed URL` (and also available before/after loading the preview) that calls `adminDownloadDocumentServerFn` and downloads the image locally.

---

## Requirement 6: Clean Up Duplicate/Extra Admin Roles & Keep Only `vtabadmin@vtab.com`

### Goal
In **Super Admin Controls -> Current Reviewers & Admins**, duplicate entries (like repeated `Platform Admin / admin@local.test` rows caused by `user_roles` composite PK `(user_id, role_id, assigned_at)`) must be removed, and **only `vtabadmin@vtab.com`** should remain active as Admin / Super Admin.

### Exact Implementation
1. **Deduplicate & Filter in `src/lib/server-actions.ts` (`adminManageRolesServerFn`):**
   - In `operation === "list_admins"`: deduplicate returned rows by `${row.user_id}:${code}` (or `user_id` + aggregated roles array) so the UI never displays duplicate cards for the same user/role.
   - In `operation === "revoke_role"`: update all matching rows (`eq("user_id", ...).eq("role_id", ...).is("revoked_at", null)`) so all duplicate active rows for that user+role are revoked together.
2. **Database Cleanup (One-time SQL script in `database/` — remember `AGENTS.md`: do NOT touch `supabase/migrations/`):**
   - Add an idempotent SQL script `database/04_keep_only_vtabadmin.sql` (for execution in Supabase SQL Editor) that:
     - Sets `revoked_at = now()` on all active `user_roles` rows for `admin` and `super_admin` where `user_id` is **not** `vtabadmin@vtab.com`.
     - Keeps only a single active `admin` and single active `super_admin` row for `vtabadmin@vtab.com` (revoking any duplicate older rows if multiple exist).
   - Also optionally expose a **`Cleanup Duplicate / Non-Primary Admins`** action in `adminManageRolesServerFn` (restricted to `super_admin`) that revokes all `admin`/`super_admin` roles except `vtabadmin@vtab.com`, or run the SQL directly against Supabase via `SUPABASE_SERVICE_ROLE_KEY` if available during execution.

---

## Requirement 7: Admin Panel User Management (List All Users, Add User, Remove User)

### Goal
In `src/routes/admin.tsx`, add a **Users** tab where the administrator (`vtabadmin@vtab.com`) can view all registered user accounts, create a new user account, or permanently remove/delete a user account.

### Exact Implementation
1. **Server Actions (`src/lib/server-actions.ts`):**
   - Add `adminManageUsersServerFn` (verifying `admin` or `super_admin` role via `verifyAccessToken` + `getUserRoleCodes`) supporting:
     - **`list_users`:** Query `public.profiles` (`id, full_legal_name, display_name, email, account_type, preferences, created_at`) plus active `user_roles` and latest `identity_submissions` status (`not_started`, `pending_review`, `verified`, etc.), returning normalized user rows sorted by `created_at` descending.
     - **`create_user`:** Accept `{ fullName, email, password, accountType: "buyer" | "seller", stateCode }`. Validate email, password (min 8 chars), role (`buyer` | `seller`), and US `stateCode`. Create the user via `adminClient.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_legal_name, account_type, state_code, terms_accepted: true, privacy_acknowledged: true } })`, update `public.profiles` (`preferences: { state_code }`), and ensure the matching `buyer` or `seller` role is assigned in `user_roles`.
     - **`delete_user`:** Accept `{ targetUserId }`.
       - **Safety Guards:** Never allow deleting `caller.id` (self) OR any user whose email is `vtabadmin@vtab.com` or who holds an active `super_admin` role.
       - Clean up any Storage files under `signed-agreements/${targetUserId}/` and identity documents if present, then call `adminClient.auth.admin.deleteUser(targetUserId)` (which cascades `profiles` / related rows per foreign keys).
2. **Admin UI (`src/routes/admin.tsx`):**
   - Add a **`Users`** tab button next to `Identity Review Queue`, `Signed Agreements`, and `Super Admin Controls`.
   - Include:
     - Search box (filter by name, email, role, or US state).
     - **Add User** form/modal (`Full Legal Name`, `Email`, `Temporary Password`, `Role: Buyer | Seller`, `US State`).
     - User list showing Name, Email, Role badge, Enrolled US State, ID Verification Status, and a **`Remove Account`** button with an inline confirmation prompt before deleting.

