-- =============================================================================
-- OpenBid US Real Estate Auction Discovery Marketplace
-- 001_initial_schema.sql
-- Adapted cleanly for the connected Supabase project (existing profiles, roles, user_roles).
-- Run this first in the Supabase SQL Editor.
-- =============================================================================

create extension if not exists pgcrypto;

-- -----------------------------------------------------------------------------
-- Updated-at trigger helper
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- App Settings (configurable access & retention policy)
-- -----------------------------------------------------------------------------
create table if not exists public.app_settings (
  key text primary key,
  value_json jsonb not null,
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.app_settings (key, value_json)
values
  ('require_verified_id_for_browsing', '{"enabled": true}'::jsonb),
  ('max_id_file_size_bytes', '{"bytes": 10485760}'::jsonb),
  ('id_retention_policy', '{"days": null, "note": "Pending client legal retention confirmation."}'::jsonb)
on conflict (key) do nothing;

-- -----------------------------------------------------------------------------
-- Profiles (Extends existing public.profiles without breaking existing columns)
-- -----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  full_legal_name text,
  email text,
  account_status text default 'active',
  account_type text not null default 'buyer' check (account_type in ('buyer', 'seller', 'both')),
  terms_accepted boolean default false,
  terms_accepted_at timestamptz,
  privacy_acknowledged_at timestamptz,
  preferences jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles add column if not exists full_legal_name text;
alter table public.profiles add column if not exists account_type text not null default 'buyer';
alter table public.profiles add column if not exists privacy_acknowledged_at timestamptz;
alter table public.profiles add column if not exists terms_accepted boolean default false;
alter table public.profiles add column if not exists terms_accepted_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_account_type_check'
  ) then
    alter table public.profiles
      add constraint profiles_account_type_check
      check (account_type in ('buyer', 'seller', 'both'));
  end if;
end $$;

update public.profiles
set full_legal_name = coalesce(full_legal_name, display_name, 'Account Holder')
where full_legal_name is null;

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- Roles & User Roles (Adapts to existing public.roles + public.user_roles)
-- -----------------------------------------------------------------------------
create table if not exists public.roles (
  id serial primary key,
  code text not null unique,
  description text
);

alter table public.roles drop constraint if exists roles_code_check;
alter table public.roles
  add constraint roles_code_check
  check (
    code in (
      'buyer',
      'seller',
      'support',
      'property_manager',
      'finance',
      'compliance',
      'admin',
      'super_admin'
    )
  );

insert into public.roles (code, description)
values
  ('buyer', 'Verified property buyer / prospective bidder'),
  ('seller', 'Property seller'),
  ('admin', 'Platform administrator / ID reviewer'),
  ('super_admin', 'Super administrator managing reviewers and settings')
on conflict (code) do nothing;

create table if not exists public.user_roles (
  user_id uuid not null references public.profiles (id) on delete cascade,
  role_id integer not null references public.roles (id) on delete cascade,
  assigned_by uuid references auth.users (id) on delete set null,
  assigned_at timestamptz not null default now(),
  revoked_at timestamptz,
  primary key (user_id, role_id)
);

create index if not exists idx_user_roles_user_id on public.user_roles (user_id);
create index if not exists idx_user_roles_role_id on public.user_roles (role_id);

-- -----------------------------------------------------------------------------
-- Manual Identity Verification Submissions & Documents
-- -----------------------------------------------------------------------------
create table if not exists public.identity_submissions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  document_type text not null check (
    document_type in (
      'us_drivers_license',
      'us_state_id',
      'us_passport',
      'us_passport_card',
      'permanent_resident_card'
    )
  ),
  status text not null default 'pending_review' check (
    status in (
      'not_started',
      'pending_review',
      'under_review',
      'needs_resubmission',
      'verified',
      'rejected',
      'escalated'
    )
  ),
  attestation_confirmed boolean not null default false,
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewer_id uuid references public.profiles (id) on delete set null,
  decision_reason text,
  user_instructions text,
  internal_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_identity_submissions_user_id on public.identity_submissions (user_id, submitted_at desc);
create index if not exists idx_identity_submissions_status on public.identity_submissions (status, submitted_at asc);

drop trigger if exists trg_identity_submissions_updated_at on public.identity_submissions;
create trigger trg_identity_submissions_updated_at
  before update on public.identity_submissions
  for each row execute function public.set_updated_at();

create table if not exists public.identity_documents (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.identity_submissions (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  document_side text not null check (document_side in ('front', 'back', 'identity_page')),
  storage_path text not null unique,
  mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp')),
  file_size_bytes integer not null check (file_size_bytes > 0 and file_size_bytes <= 10485760),
  sha256_hash text,
  created_at timestamptz not null default now(),
  unique (submission_id, document_side)
);

create index if not exists idx_identity_documents_submission_id on public.identity_documents (submission_id);

-- -----------------------------------------------------------------------------
-- Append-only Identity Review Audit Trail
-- -----------------------------------------------------------------------------
create table if not exists public.identity_review_audit (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.identity_submissions (id) on delete cascade,
  reviewer_id uuid references public.profiles (id) on delete set null,
  previous_status text check (
    previous_status is null or previous_status in (
      'not_started',
      'pending_review',
      'under_review',
      'needs_resubmission',
      'verified',
      'rejected',
      'escalated'
    )
  ),
  new_status text not null check (
    new_status in (
      'not_started',
      'pending_review',
      'under_review',
      'needs_resubmission',
      'verified',
      'rejected',
      'escalated'
    )
  ),
  reason text,
  user_instructions text,
  internal_notes text,
  created_at timestamptz not null default now()
);

create index if not exists idx_identity_review_audit_submission on public.identity_review_audit (submission_id, created_at desc);

create or replace function public.prevent_audit_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'identity_review_audit is append-only and cannot be modified or deleted';
end;
$$;

drop trigger if exists trg_identity_review_audit_immutable on public.identity_review_audit;
create trigger trg_identity_review_audit_immutable
  before update or delete on public.identity_review_audit
  for each row execute function public.prevent_audit_mutation();

-- -----------------------------------------------------------------------------
-- Buyer Questionnaire Tables
-- -----------------------------------------------------------------------------
create table if not exists public.buyer_profiles (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  buying_as text not null check (buying_as in ('individual', 'company')),
  first_time_buyer text not null check (first_time_buyer in ('yes', 'no')),
  purchase_method text not null check (purchase_method in ('cash', 'financing', 'both', 'not_sure')),
  funds_available text not null check (funds_available in ('yes', 'no', 'prefer_not_to_say')),
  mortgage_preapproval text not null check (mortgage_preapproval in ('yes', 'no', 'not_applicable', 'in_progress')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_buyer_profiles_updated_at on public.buyer_profiles;
create trigger trg_buyer_profiles_updated_at
  before update on public.buyer_profiles
  for each row execute function public.set_updated_at();

create table if not exists public.buyer_property_preferences (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  property_types text[] not null default '{}',
  min_budget_usd numeric(14, 2) check (min_budget_usd is null or min_budget_usd >= 0),
  max_budget_usd numeric(14, 2) check (max_budget_usd is null or max_budget_usd >= 0),
  acceptable_conditions text[] not null default '{}',
  bedrooms_preference text not null default 'No preference',
  bathrooms_preference text not null default 'No preference',
  size_preference text not null default 'No preference',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_buyer_budget_range check (
    min_budget_usd is null or max_budget_usd is null or min_budget_usd <= max_budget_usd
  )
);

drop trigger if exists trg_buyer_property_preferences_updated_at on public.buyer_property_preferences;
create trigger trg_buyer_property_preferences_updated_at
  before update on public.buyer_property_preferences
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- Seller Questionnaire Tables (Profile & Portfolio intent only — NO listings)
-- -----------------------------------------------------------------------------
create table if not exists public.seller_profiles (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  registering_as text not null check (registering_as in ('individual', 'company')),
  full_name text not null,
  company_name text,
  business_email text not null,
  associated_with_auction_company text not null check (associated_with_auction_company in ('yes', 'no')),
  property_types text[] not null default '{}',
  operating_states text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_seller_profiles_updated_at on public.seller_profiles;
create trigger trg_seller_profiles_updated_at
  before update on public.seller_profiles
  for each row execute function public.set_updated_at();

create table if not exists public.seller_portfolio_profiles (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  has_available_properties text not null check (has_available_properties in ('yes', 'no', 'planning')),
  property_count_range text,
  relationship_to_properties text,
  portfolio_property_types text[] not null default '{}',
  scheduled_for_auction text check (scheduled_for_auction is null or scheduled_for_auction in ('yes', 'no', 'some', 'not_yet')),
  portfolio_states text[] not null default '{}',
  request_onboarding_contact text not null check (request_onboarding_contact in ('yes', 'no')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_seller_portfolio_profiles_updated_at on public.seller_portfolio_profiles;
create trigger trg_seller_portfolio_profiles_updated_at
  before update on public.seller_portfolio_profiles
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- Preferred Location (Private per user)
-- -----------------------------------------------------------------------------
create table if not exists public.user_locations (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  entry_mode text not null check (entry_mode in ('gps', 'manual')),
  location_label text not null,
  state_code text not null,
  city text not null,
  zip_code text,
  latitude double precision,
  longitude double precision,
  radius_miles integer not null default 25 check (radius_miles >= 5 and radius_miles <= 500),
  location_confirmed boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_user_locations_updated_at on public.user_locations;
create trigger trg_user_locations_updated_at
  before update on public.user_locations
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- Approved / Demo Auction Property Inventory
-- -----------------------------------------------------------------------------
create table if not exists public.auction_properties (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  is_demo boolean not null default true,
  source_label text not null default 'DEMO DATA',
  address_line text not null,
  city text not null,
  state_code text not null,
  zip_code text not null,
  latitude double precision,
  longitude double precision,
  property_type text not null,
  auction_status text not null check (auction_status in ('active', 'upcoming', 'scheduled')),
  starting_bid_usd numeric(14, 2),
  auction_date timestamptz,
  bedrooms integer,
  bathrooms numeric(3, 1),
  sqft integer,
  condition text,
  summary text,
  created_at timestamptz not null default now()
);

create index if not exists idx_auction_properties_state on public.auction_properties (state_code, auction_status);
create index if not exists idx_auction_properties_type on public.auction_properties (property_type);

create table if not exists public.property_images (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.auction_properties (id) on delete cascade,
  image_url text not null,
  alt_text text,
  sort_order integer not null default 0
);

create index if not exists idx_property_images_property on public.property_images (property_id, sort_order);

-- -----------------------------------------------------------------------------
-- Distance Helper (Pure SQL Haversine in miles)
-- -----------------------------------------------------------------------------
create or replace function public.haversine_miles(
  lat1 double precision,
  lon1 double precision,
  lat2 double precision,
  lon2 double precision
)
returns double precision
language sql
immutable
as $$
  select case
    when lat1 is null or lon1 is null or lat2 is null or lon2 is null then null
    else 3958.8 * 2 * asin(
      sqrt(
        power(sin(radians((lat2 - lat1) / 2)), 2) +
        cos(radians(lat1)) * cos(radians(lat2)) *
        power(sin(radians((lon2 - lon1) / 2)), 2)
      )
    )
  end;
$$;

-- -----------------------------------------------------------------------------
-- Auth User Signup Provisioning Trigger (Never grants admin/super_admin)
-- -----------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_account_type text;
  v_full_name text;
  v_buyer_role_id integer;
  v_seller_role_id integer;
  v_terms boolean;
  v_privacy boolean;
begin
  v_account_type := coalesce(new.raw_user_meta_data ->> 'account_type', 'buyer');
  if v_account_type not in ('buyer', 'seller', 'both') then
    v_account_type := 'buyer';
  end if;

  v_full_name := coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_legal_name'), ''), 'Account Holder');
  v_terms := coalesce((new.raw_user_meta_data ->> 'terms_accepted')::boolean, false);
  v_privacy := coalesce((new.raw_user_meta_data ->> 'privacy_acknowledged')::boolean, false);

  insert into public.profiles (
    id,
    display_name,
    full_legal_name,
    email,
    account_status,
    account_type,
    terms_accepted,
    terms_accepted_at,
    privacy_acknowledged_at
  )
  values (
    new.id,
    v_full_name,
    v_full_name,
    coalesce(new.email, ''),
    'active',
    v_account_type,
    v_terms,
    case when v_terms then now() else null end,
    case when v_privacy then now() else null end
  )
  on conflict (id) do update
    set display_name = excluded.display_name,
        full_legal_name = excluded.full_legal_name,
        email = excluded.email,
        account_type = excluded.account_type;

  select id into v_buyer_role_id from public.roles where code = 'buyer' limit 1;
  select id into v_seller_role_id from public.roles where code = 'seller' limit 1;

  if v_account_type in ('buyer', 'both') and v_buyer_role_id is not null then
    if not exists (
      select 1 from public.user_roles
      where user_id = new.id and role_id = v_buyer_role_id and revoked_at is null
    ) then
      insert into public.user_roles (user_id, role_id)
      values (new.id, v_buyer_role_id);
    end if;
  end if;

  if v_account_type in ('seller', 'both') and v_seller_role_id is not null then
    if not exists (
      select 1 from public.user_roles
      where user_id = new.id and role_id = v_seller_role_id and revoked_at is null
    ) then
      insert into public.user_roles (user_id, role_id)
      values (new.id, v_seller_role_id);
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
