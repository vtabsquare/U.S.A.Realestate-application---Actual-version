# AI Document-First Onboarding — Implementation Notes

Implements `docs/AI_DOCUMENT_ONBOARDING_AGENT_SPEC.md`. All changes are additive; the existing
register / login / verify-email / onboarding / properties / admin flows behave as before.

## New files
| File | Purpose |
| --- | --- |
| `database/006_ai_onboarding_agent.sql` | `mock_stripe_identity_records` (5 seeded records), `ai_onboarding_applications`, RLS (admin read-only; writes via service role) |
| `src/lib/ai-onboarding.ts` | Shared zod schemas + pure matching/normalizing helpers (client + server) |
| `src/routes/agent-onboarding.tsx` | Upload → AI reading → editable preview with **AI Prefilled** badges + Stripe badge → submitted |
| `src/routes/first-time-login.tsx` | Email + OTP login for admin-approved users (with "request a new code") |
| `src/routes/set-password.tsx` | Sets the permanent password, clears `must_set_password`, redirects to `/dashboard` |
| `src/components/admin-ai-onboarding-panel.tsx` | Admin "AI Onboarding" tab: 60s signed ID image, AI vs submitted table, Stripe match, Approve & Send OTP / Reject / Resend OTP |
| `src/test/ai-onboarding.test.ts` | Unit tests for matching, merge, and validation |

## Server actions added to `src/lib/server-actions.ts` (section 8)
`extractAndVerifyIdDocumentFn`, `submitAiOnboardingApplicationFn`, `adminListAiOnboardingApplicationsFn`,
`adminGetAiOnboardingDocumentUrlFn`, `adminApproveAiOnboardingFn`, `adminRejectAiOnboardingFn`,
`requestFirstTimeOtpFn`, `verifyFirstTimeOtpAndRedirectFn`, `completeFirstTimePasswordFn`.

## Small edits to existing files
- `src/routes/admin.tsx` — new **AI Onboarding** tab.
- `src/routes/login.tsx`, `src/routes/register.tsx` — links to the AI agent and first-time OTP login.
- `src/routes/__root.tsx` — `/agent-onboarding`, `/first-time-login`, `/set-password` added to the deep-link allowlist (otherwise email links bounced to `/`).
- `src/components/auth-guard.tsx` — users with `must_set_password: true` are asked to create a password before protected pages. No effect on any other user.
- `.env.example` — `LOVABLE_API_KEY`, `LOVABLE_AI_MODEL`.

## Design decisions
- **Tamper-proof extraction:** the AI + Stripe result is HMAC-signed on the server (1 hour validity). Submit verifies it, so the browser cannot forge `ai_extracted_json`, match status, or the storage path.
- **Stripe match rules:** doc # + name + DOB agree → `matched` (Stripe record is authoritative for every field); doc # alone, or name + DOB → `partial_match` (Stripe only fills blanks); otherwise `no_match`.
- **No AI key / AI error:** the upload still succeeds and the user fills the fields manually; the admin verifies visually.
- **Agreements:** the preview step includes the same Buyer/Seller agreement + e-signature as `/register`; on approval the signed PDF is generated and appears in the Signed Agreements tab.
- **On approval:** Auth user (random hidden password, `must_set_password: true`), profile, role, `identity_submissions` = verified + `identity_documents` + audit entry, `user_locations` (manual, confirmed, city/state centroid), ID image moved to `{user_id}/{submission_id}/`. Any failure rolls the user back.
- **OTP:** Supabase `generateLink({ type: "magiclink" })` email OTP, sent via Brevo. Expiry follows your Supabase Auth "Email OTP expiration" setting (set it to 900s for the 15-minute window in the spec).
- **Linking existing accounts:** intentionally refused. If the email already has an account, the applicant is told to sign in.

## Test checklist
1. Run `database/006_ai_onboarding_agent.sql` in the Supabase SQL Editor.
2. Set `LOVABLE_API_KEY` (plus existing `SUPABASE_SERVICE_ROLE_KEY`, `BREVO_API_KEY`, `VITE_APP_URL`) in `.env` and Render.
3. Follow spec §6 using the Elena Rostova mock ID (spec §7).
4. `npm test` — 46 tests pass.
