-- =============================================================================
-- OpenBid US Real Estate Auction Discovery Marketplace
-- 006_ai_onboarding_agent.sql
-- AI Document-First Onboarding Agent + Mock Stripe Identity verification DB.
--
-- ADDITIVE ONLY: creates two new tables and their policies. It does not alter
-- any existing table, trigger, policy, or storage rule from 001-005.
-- Run after 001-005 in the Supabase SQL Editor. Safe to re-run.
-- =============================================================================

create extension if not exists pgcrypto;

-- -----------------------------------------------------------------------------
-- A. Mock Stripe Identity verification records (test data only)
-- -----------------------------------------------------------------------------
create table if not exists public.mock_stripe_identity_records (
  id uuid primary key default gen_random_uuid(),
  full_legal_name text not null,
  date_of_birth date not null,
  document_type text not null check (
    document_type in ('us_drivers_license', 'us_state_id', 'us_passport')
  ),
  document_number text not null unique,
  address_line text not null,
  city text not null,
  state_code text not null,
  zip_code text not null,
  stripe_verification_status text not null default 'verified' check (
    stripe_verification_status in ('verified', 'requires_review')
  ),
  stripe_reference_id text not null unique,
  created_at timestamptz not null default now()
);

create index if not exists idx_mock_stripe_name_dob
  on public.mock_stripe_identity_records (lower(full_legal_name), date_of_birth);

insert into public.mock_stripe_identity_records (
  full_legal_name,
  date_of_birth,
  document_type,
  document_number,
  address_line,
  city,
  state_code,
  zip_code,
  stripe_verification_status,
  stripe_reference_id
)
values
  ('Elena Rostova', '1990-04-15', 'us_drivers_license', 'D9482710', '742 Evergreen Terrace', 'Los Angeles', 'CA', '90012', 'verified', 'vs_mock_ca_001'),
  ('Marcus Vance', '1985-11-22', 'us_drivers_license', 'F3829104', '1280 Market St', 'San Francisco', 'CA', '94102', 'verified', 'vs_mock_ca_002'),
  ('Priya Nair', '1993-07-08', 'us_drivers_license', 'C7741290', '415 Broadway', 'San Diego', 'CA', '92101', 'verified', 'vs_mock_ca_003'),
  ('David Kim', '1988-02-19', 'us_state_id', 'S5519083', '910 Capitol Mall', 'Sacramento', 'CA', '95814', 'verified', 'vs_mock_ca_004'),
  ('Sofia Alvarez', '1995-09-30', 'us_drivers_license', 'B1194028', '200 E Santa Clara St', 'San Jose', 'CA', '95113', 'requires_review', 'vs_mock_ca_005')
on conflict (document_number) do nothing;

-- -----------------------------------------------------------------------------
-- B. AI onboarding applications (pre-account submissions awaiting admin review)
-- -----------------------------------------------------------------------------
create table if not exists public.ai_onboarding_applications (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  account_type text not null check (account_type in ('buyer', 'seller')),
  document_type text not null check (
    document_type in ('us_drivers_license', 'us_state_id', 'us_passport')
  ),
  storage_path text not null,
  ai_extracted_json jsonb not null default '{}'::jsonb,
  ai_prefilled_fields text[] not null default '{}',
  mock_stripe_record_id uuid references public.mock_stripe_identity_records (id) on delete set null,
  stripe_match_status text not null default 'no_match' check (
    stripe_match_status in ('matched', 'partial_match', 'no_match')
  ),
  submitted_full_name text not null,
  submitted_dob date,
  submitted_document_number text,
  submitted_address text,
  submitted_city text,
  submitted_state_code text,
  submitted_zip_code text,
  -- Buyer/Seller agreement accepted on the preview screen (same wording as /register).
  agreement_accepted boolean not null default false,
  agreement_signature text,
  status text not null default 'pending_admin_approval' check (
    status in ('pending_admin_approval', 'approved', 'rejected')
  ),
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  rejection_reason text,
  auth_user_id uuid references auth.users (id) on delete set null,
  otp_sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_ai_onboarding_status
  on public.ai_onboarding_applications (status, created_at asc);

create index if not exists idx_ai_onboarding_email
  on public.ai_onboarding_applications (lower(email));

-- Only one open (pending) application per email address at a time.
create unique index if not exists uq_ai_onboarding_pending_email
  on public.ai_onboarding_applications (lower(email))
  where status = 'pending_admin_approval';

drop trigger if exists trg_ai_onboarding_applications_updated_at on public.ai_onboarding_applications;
create trigger trg_ai_onboarding_applications_updated_at
  before update on public.ai_onboarding_applications
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- C. Row Level Security
-- All writes go through server actions using the service role key (which
-- bypasses RLS). Browsers get read access for admins only; anonymous and
-- regular users get no access at all.
-- -----------------------------------------------------------------------------
alter table public.mock_stripe_identity_records enable row level security;
alter table public.ai_onboarding_applications enable row level security;

drop policy if exists "Admins read mock stripe identity records" on public.mock_stripe_identity_records;
create policy "Admins read mock stripe identity records"
  on public.mock_stripe_identity_records for select
  to authenticated
  using (public.is_admin_reviewer(auth.uid()));

drop policy if exists "Admins read ai onboarding applications" on public.ai_onboarding_applications;
create policy "Admins read ai onboarding applications"
  on public.ai_onboarding_applications for select
  to authenticated
  using (public.is_admin_reviewer(auth.uid()));

-- -----------------------------------------------------------------------------
-- D. First-time password flag
-- No schema change is needed: `must_set_password` is stored in
-- auth.users.raw_user_meta_data and mirrored in profiles.preferences by the
-- server action adminApproveAiOnboardingFn, then cleared by
-- completeFirstTimePasswordFn on /set-password.
--
-- ID images for this flow are uploaded by the server (service role) to the
-- existing private `identity-documents` bucket under
-- `agent-onboarding/{uuid}/front.{ext}` and moved to `{user_id}/{submission_id}/`
-- on approval. No new storage policy is required.
-- -----------------------------------------------------------------------------
