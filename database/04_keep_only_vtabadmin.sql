-- =============================================================================
-- 04_keep_only_vtabadmin.sql
-- One-time, idempotent cleanup: keep ONLY vtabadmin@vtab.com as Admin / Super Admin.
--
-- Run manually in the Supabase SQL Editor. This is NOT a migration (schema changes
-- are managed in Lovable / supabase/migrations, which this project must not edit).
--
-- What it does:
--   1. Aborts if vtabadmin@vtab.com has no profile (prevents locking out every admin).
--   2. Ensures vtabadmin@vtab.com has exactly one active `admin` and one active
--      `super_admin` row (re-activates the newest row or inserts one if missing,
--      and revokes duplicate active rows).
--   3. Revokes every other active `admin` / `super_admin` assignment.
-- Safe to run more than once.
-- =============================================================================

do $$
declare
  v_primary_id uuid;
  v_role record;
  v_keep_assigned_at timestamptz;
begin
  select id into v_primary_id
  from public.profiles
  where lower(email) = 'vtabadmin@vtab.com'
  limit 1;

  if v_primary_id is null then
    raise exception 'vtabadmin@vtab.com has no profile row; aborting so no admin is locked out.';
  end if;

  for v_role in
    select id, code from public.roles where code in ('admin', 'super_admin')
  loop
    -- Earliest still-active row for the primary admin (if any).
    select assigned_at into v_keep_assigned_at
    from public.user_roles
    where user_id = v_primary_id and role_id = v_role.id and revoked_at is null
    order by assigned_at asc
    limit 1;

    if v_keep_assigned_at is null then
      -- No active row: re-activate the newest historical row, or insert a fresh one.
      select assigned_at into v_keep_assigned_at
      from public.user_roles
      where user_id = v_primary_id and role_id = v_role.id
      order by assigned_at desc
      limit 1;

      if v_keep_assigned_at is null then
        insert into public.user_roles (user_id, role_id, assigned_by, assigned_at, revoked_at)
        values (v_primary_id, v_role.id, v_primary_id, now(), null);
      else
        update public.user_roles
        set revoked_at = null
        where user_id = v_primary_id
          and role_id = v_role.id
          and assigned_at = v_keep_assigned_at;
      end if;
    else
      -- Revoke duplicate active rows, keeping the earliest one.
      update public.user_roles
      set revoked_at = now()
      where user_id = v_primary_id
        and role_id = v_role.id
        and revoked_at is null
        and assigned_at <> v_keep_assigned_at;
    end if;

    v_keep_assigned_at := null;
  end loop;

  -- Revoke every other active admin / super_admin assignment.
  update public.user_roles ur
  set revoked_at = now()
  from public.roles r
  where ur.role_id = r.id
    and r.code in ('admin', 'super_admin')
    and ur.user_id <> v_primary_id
    and ur.revoked_at is null;
end;
$$;

-- Verify: should list only vtabadmin@vtab.com, once per role.
select p.email, r.code as role, ur.assigned_at
from public.user_roles ur
join public.roles r on r.id = ur.role_id
join public.profiles p on p.id = ur.user_id
where r.code in ('admin', 'super_admin')
  and ur.revoked_at is null
order by p.email, r.code;
