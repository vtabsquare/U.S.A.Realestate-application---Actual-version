-- =============================================================================
-- OpenBid US Real Estate Auction Discovery Marketplace
-- 002_rls_and_storage.sql
-- Adapted cleanly for public.roles + public.user_roles (role_id, revoked_at).
-- Run second in the Supabase SQL Editor.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Authorization Helper Functions (SECURITY DEFINER)
-- -----------------------------------------------------------------------------
create or replace function public.has_role(uid uuid, check_role text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    where ur.user_id = uid
      and ur.revoked_at is null
      and r.code = check_role
  );
$$;

create or replace function public.is_admin_reviewer(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    where ur.user_id = uid
      and ur.revoked_at is null
      and r.code in ('admin', 'super_admin')
  );
$$;

create or replace function public.is_super_admin(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    where ur.user_id = uid
      and ur.revoked_at is null
      and r.code = 'super_admin'
  );
$$;

create or replace function public.can_browse_properties(uid uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_require_verified boolean := true;
  v_setting jsonb;
begin
  if uid is null then
    return false;
  end if;

  if public.is_admin_reviewer(uid) then
    return true;
  end if;

  select value_json into v_setting
  from public.app_settings
  where key = 'require_verified_id_for_browsing';

  if v_setting is not null and (v_setting ->> 'enabled') is not null then
    v_require_verified := (v_setting ->> 'enabled')::boolean;
  end if;

  if not v_require_verified then
    return exists (
      select 1
      from public.profiles p
      where p.id = uid
        and p.account_type in ('buyer', 'both')
    );
  end if;

  return exists (
    select 1
    from public.identity_submissions s
    join public.profiles p on p.id = s.user_id
    where s.user_id = uid
      and s.status = 'verified'
      and p.account_type in ('buyer', 'both')
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Enable Row Level Security on every exposed table
-- -----------------------------------------------------------------------------
alter table public.app_settings enable row level security;
alter table public.profiles enable row level security;
alter table public.roles enable row level security;
alter table public.user_roles enable row level security;
alter table public.identity_submissions enable row level security;
alter table public.identity_documents enable row level security;
alter table public.identity_review_audit enable row level security;
alter table public.buyer_profiles enable row level security;
alter table public.buyer_property_preferences enable row level security;
alter table public.seller_profiles enable row level security;
alter table public.seller_portfolio_profiles enable row level security;
alter table public.user_locations enable row level security;
alter table public.auction_properties enable row level security;
alter table public.property_images enable row level security;

-- -----------------------------------------------------------------------------
-- app_settings & roles Policies
-- -----------------------------------------------------------------------------
drop policy if exists "Authenticated users can read app settings" on public.app_settings;
create policy "Authenticated users can read app settings"
  on public.app_settings for select
  to authenticated
  using (true);

drop policy if exists "Super admin can update app settings" on public.app_settings;
create policy "Super admin can update app settings"
  on public.app_settings for update
  to authenticated
  using (public.is_super_admin(auth.uid()))
  with check (public.is_super_admin(auth.uid()));

drop policy if exists "Authenticated users can read roles catalog" on public.roles;
create policy "Authenticated users can read roles catalog"
  on public.roles for select
  to authenticated
  using (true);

-- -----------------------------------------------------------------------------
-- profiles Policies
-- -----------------------------------------------------------------------------
drop policy if exists "Users read own profile or admin reads applicant profile" on public.profiles;
create policy "Users read own profile or admin reads applicant profile"
  on public.profiles for select
  to authenticated
  using (auth.uid() = id or public.is_admin_reviewer(auth.uid()));

drop policy if exists "Users update own profile" on public.profiles;
create policy "Users update own profile"
  on public.profiles for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- -----------------------------------------------------------------------------
-- user_roles Policies (Users cannot escalate their own privileges)
-- -----------------------------------------------------------------------------
drop policy if exists "Users read own roles or super admin reads all roles" on public.user_roles;
create policy "Users read own roles or super admin reads all roles"
  on public.user_roles for select
  to authenticated
  using (auth.uid() = user_id or public.is_super_admin(auth.uid()));

drop policy if exists "Super admin can insert roles" on public.user_roles;
create policy "Super admin can insert roles"
  on public.user_roles for insert
  to authenticated
  with check (public.is_super_admin(auth.uid()));

drop policy if exists "Super admin can update roles" on public.user_roles;
create policy "Super admin can update roles"
  on public.user_roles for update
  to authenticated
  using (public.is_super_admin(auth.uid()))
  with check (public.is_super_admin(auth.uid()));

drop policy if exists "Super admin can delete roles" on public.user_roles;
create policy "Super admin can delete roles"
  on public.user_roles for delete
  to authenticated
  using (public.is_super_admin(auth.uid()));

-- -----------------------------------------------------------------------------
-- identity_submissions Policies
-- -----------------------------------------------------------------------------
drop policy if exists "Users read own submissions or admin reads all" on public.identity_submissions;
create policy "Users read own submissions or admin reads all"
  on public.identity_submissions for select
  to authenticated
  using (auth.uid() = user_id or public.is_admin_reviewer(auth.uid()));

drop policy if exists "Users can insert only pending_review submissions" on public.identity_submissions;
create policy "Users can insert only pending_review submissions"
  on public.identity_submissions for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and status = 'pending_review'
    and reviewer_id is null
    and reviewed_at is null
    and attestation_confirmed = true
  );

-- -----------------------------------------------------------------------------
-- identity_documents Policies (Private metadata only; never public URLs)
-- -----------------------------------------------------------------------------
drop policy if exists "Users read own document metadata or admin reads all" on public.identity_documents;
create policy "Users read own document metadata or admin reads all"
  on public.identity_documents for select
  to authenticated
  using (auth.uid() = user_id or public.is_admin_reviewer(auth.uid()));

drop policy if exists "Users insert own document metadata for pending submission" on public.identity_documents;
create policy "Users insert own document metadata for pending submission"
  on public.identity_documents for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and exists (
      select 1
      from public.identity_submissions s
      where s.id = submission_id
        and s.user_id = auth.uid()
        and s.status = 'pending_review'
    )
  );

-- -----------------------------------------------------------------------------
-- identity_review_audit Policies (Append-only for reviewers/admins)
-- -----------------------------------------------------------------------------
drop policy if exists "Admins read audit history or users read own submission audit" on public.identity_review_audit;
create policy "Admins read audit history or users read own submission audit"
  on public.identity_review_audit for select
  to authenticated
  using (
    public.is_admin_reviewer(auth.uid())
    or exists (
      select 1
      from public.identity_submissions s
      where s.id = submission_id
        and s.user_id = auth.uid()
    )
  );

drop policy if exists "Admins append audit records" on public.identity_review_audit;
create policy "Admins append audit records"
  on public.identity_review_audit for insert
  to authenticated
  with check (public.is_admin_reviewer(auth.uid()) and reviewer_id = auth.uid());

-- -----------------------------------------------------------------------------
-- Buyer, Seller, and Location Policies (Strictly user-owned)
-- -----------------------------------------------------------------------------
drop policy if exists "Users manage own buyer profile" on public.buyer_profiles;
create policy "Users manage own buyer profile"
  on public.buyer_profiles for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users manage own buyer preferences" on public.buyer_property_preferences;
create policy "Users manage own buyer preferences"
  on public.buyer_property_preferences for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users manage own seller profile" on public.seller_profiles;
create policy "Users manage own seller profile"
  on public.seller_profiles for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users manage own seller portfolio" on public.seller_portfolio_profiles;
create policy "Users manage own seller portfolio"
  on public.seller_portfolio_profiles for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users manage own location" on public.user_locations;
create policy "Users manage own location"
  on public.user_locations for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- -----------------------------------------------------------------------------
-- Auction Properties & Images Policies (Enforces Verified Identity Access Policy)
-- -----------------------------------------------------------------------------
drop policy if exists "Verified buyers or admins read auction properties" on public.auction_properties;
create policy "Verified buyers or admins read auction properties"
  on public.auction_properties for select
  to authenticated
  using (public.can_browse_properties(auth.uid()));

drop policy if exists "Verified buyers or admins read property images" on public.property_images;
create policy "Verified buyers or admins read property images"
  on public.property_images for select
  to authenticated
  using (public.can_browse_properties(auth.uid()));

-- -----------------------------------------------------------------------------
-- Private Storage Bucket for Government ID Images
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'identity-documents',
  'identity-documents',
  false,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = false,
      file_size_limit = 10485760,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "Users upload ID images to own folder only" on storage.objects;
create policy "Users upload ID images to own folder only"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'identity-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
