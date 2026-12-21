-- RepairWala Production Database Schema Reference for Supabase (PostgreSQL)
-- Matches the live frontend data layer column names (owner_id, job_no, item, estimate, final_amount, paid_amount).
-- Row Level Security (RLS) is STRICTLY enabled on every table.

create extension if not exists "pgcrypto";

-- 1. Shop profiles (linked via owner_id = auth.users.id)
create table if not exists public.shops (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references auth.users(id) on delete cascade,
  shop_name text not null check (char_length(shop_name) between 2 and 80),
  owner_name text not null check (char_length(owner_name) between 2 and 80),
  phone text not null check (phone ~ '^[6-9][0-9]{9}$'),
  address text default '',
  role text not null default 'owner' check (role in ('owner', 'staff')),
  plan text not null default 'free' check (plan in ('free', 'pro')),
  plan_valid_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.shops enable row level security;

create policy "Owners can view their own shop"
  on public.shops for select
  using (auth.uid() = owner_id);

create policy "Owners can insert their own shop"
  on public.shops for insert
  with check (auth.uid() = owner_id);

create policy "Owners can update their own shop"
  on public.shops for update
  using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id);

-- 2. Job Cards (scoped strictly by shop_id owned by auth.uid())
create table if not exists public.jobs (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  job_no text not null check (job_no ~ '^JOB-([0-9]{4,}|[2-9A-HJ-NP-Z]{6,10})$'),
  serial_no integer,
  customer_name text,
  customer_phone text,
  photo_path text,
  item text not null check (char_length(item) between 1 and 120),
  problem text not null check (char_length(problem) between 3 and 500),
  status text not null default 'Pending' check (status in ('Pending', 'Repairing', 'Ready', 'Delivered')),
  estimate numeric(10,2) not null default 0 check (estimate >= 0 and estimate <= 1000000),
  final_amount numeric(10,2) check (final_amount is null or (final_amount >= 0 and final_amount <= 1000000)),
  paid_amount numeric(10,2) not null default 0 check (paid_amount >= 0 and paid_amount <= 1000000),
  delivery_date date,
  notes text not null default '',
  customer_data_deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (shop_id, job_no),
  constraint jobs_customer_name_dpdp_check check (
    (customer_data_deleted_at is not null and customer_name is null)
    or (customer_data_deleted_at is null and customer_name is not null and char_length(customer_name) between 2 and 80)
  ),
  constraint jobs_customer_phone_dpdp_check check (
    (customer_data_deleted_at is not null and customer_phone is null)
    or (customer_data_deleted_at is null and customer_phone is not null and customer_phone ~ '^[6-9][0-9]{9}$')
  )
);

-- Safe additive columns for existing deployments
alter table public.jobs
  add column if not exists serial_no integer,
  add column if not exists delivery_date date,
  add column if not exists notes text not null default '',
  add column if not exists photo_path text,
  add column if not exists customer_data_deleted_at timestamptz;

create index if not exists idx_jobs_shop_id on public.jobs(shop_id);
create index if not exists idx_jobs_tracking on public.jobs(job_no, customer_phone);
create unique index if not exists idx_jobs_job_no_unique on public.jobs (upper(job_no));
create unique index if not exists idx_jobs_shop_serial_unique on public.jobs (shop_id, serial_no);
create index if not exists idx_jobs_status on public.jobs(shop_id, status);

alter table public.jobs enable row level security;
revoke all on table public.jobs from anon, authenticated, public;
grant select, insert, update on table public.jobs to authenticated;

-- Drop every existing policy on public.jobs (prevents stale permissive or anon/public policies)
do $$
declare
  p record;
begin
  for p in
    select policyname
    from pg_policies
    where schemaname = 'public' and tablename = 'jobs'
  loop
    execute format('drop policy if exists %I on public.jobs', p.policyname);
  end loop;
end;
$$;

-- Owner-only policies (no anon/public access; no row-level DELETE policy — see migration report)
create policy "Owners read own jobs"
  on public.jobs for select
  to authenticated
  using (
    exists (
      select 1 from public.shops s
      where s.id = jobs.shop_id and s.owner_id = auth.uid()
    )
  );

create policy "Owners insert own jobs"
  on public.jobs for insert
  to authenticated
  with check (
    exists (
      select 1 from public.shops s
      where s.id = jobs.shop_id and s.owner_id = auth.uid()
    )
  );

create policy "Owners update own jobs"
  on public.jobs for update
  to authenticated
  using (
    exists (
      select 1 from public.shops s
      where s.id = jobs.shop_id and s.owner_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.shops s
      where s.id = jobs.shop_id and s.owner_id = auth.uid()
    )
  );

-- Concurrency-safe per-shop internal serial_no on insert (separate from random customer-facing job_no)
-- Uses a transaction-scoped advisory lock per shop_id so simultaneous inserts cannot collide on serial_no.
-- Also rejects advance/paid_amount exceeding effective total (final_amount or estimate).
create or replace function public.prepare_new_job()
returns trigger
language plpgsql
as $$
declare
  v_amount_cap numeric;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.shop_id::text, 0));

  if new.serial_no is null then
    select coalesce(max(j.serial_no), 0) + 1 into new.serial_no
    from public.jobs j
    where j.shop_id = new.shop_id;
  end if;

  if new.estimate is not null and new.estimate < 0 then
    raise exception 'estimate cannot be negative.';
  end if;
  if new.final_amount is not null and new.final_amount < 0 then
    raise exception 'final_amount cannot be negative.';
  end if;
  if new.paid_amount is not null and new.paid_amount < 0 then
    raise exception 'paid_amount cannot be negative.';
  end if;

  v_amount_cap := coalesce(new.final_amount, new.estimate);
  if new.paid_amount > v_amount_cap then
    raise exception 'paid_amount cannot exceed total cost.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_prepare_new_job on public.jobs;
create trigger trg_prepare_new_job
  before insert on public.jobs
  for each row
  execute function public.prepare_new_job();

-- Enforce Delivered job lock (allowing only remaining paid_amount increases),
-- block paid_amount > total cost, restrict DPDP anonymisation to Delivered/Cancelled,
-- and lock anonymised rows permanently
create or replace function public.enforce_job_record_safety()
returns trigger
language plpgsql
as $$
declare
  v_old_other jsonb;
  v_new_other jsonb;
  v_amount_cap numeric;
begin
  new.updated_at := now();

  -- 0. Immutable columns can never be modified
  if new.job_no is distinct from old.job_no
     or new.serial_no is distinct from old.serial_no
     or new.shop_id is distinct from old.shop_id
     or new.created_at is distinct from old.created_at then
    raise exception 'Immutable columns (job_no, serial_no, shop_id, created_at) cannot be modified.';
  end if;

  -- 0b. Block negative amounts on update (null stays allowed where schema permits)
  if new.estimate is not null and new.estimate < 0 then
    raise exception 'estimate cannot be negative.';
  end if;
  if new.final_amount is not null and new.final_amount < 0 then
    raise exception 'final_amount cannot be negative.';
  end if;
  if new.paid_amount is not null and new.paid_amount < 0 then
    raise exception 'paid_amount cannot be negative.';
  end if;

  -- 1. After customer data is deleted, the ENTIRE job record is read-only (only updated_at may change)
  if old.customer_data_deleted_at is not null then
    if (to_jsonb(new) - 'updated_at') is distinct from (to_jsonb(old) - 'updated_at') then
      raise exception 'Job record is read-only after customer data deletion.';
    end if;
    return new;
  end if;

  -- 2. Anonymisation update: allowed ONLY for Delivered or Cancelled jobs,
  --    and may ONLY clear customer_name, customer_phone, photo_path and set customer_data_deleted_at
  if new.customer_data_deleted_at is not null and old.customer_data_deleted_at is null then
    if old.status not in ('Delivered', 'Cancelled') then
      raise exception 'Customer data can only be deleted when job status is Delivered or Cancelled.';
    end if;

    v_old_other := to_jsonb(old) - array['customer_name', 'customer_phone', 'photo_path', 'customer_data_deleted_at', 'updated_at'];
    v_new_other := to_jsonb(new) - array['customer_name', 'customer_phone', 'photo_path', 'customer_data_deleted_at', 'updated_at'];

    if new.customer_name is not null
       or new.customer_phone is not null
       or new.photo_path is not null
       or v_new_other is distinct from v_old_other then
      raise exception 'Customer data deletion update may only clear customer_name, customer_phone, photo_path and set customer_data_deleted_at.';
    end if;
    return new;
  end if;

  -- 3. Delivered jobs: allow ONLY paid_amount to increase (never decrease, never exceed final_amount/estimate)
  if old.status = 'Delivered' then
    v_old_other := to_jsonb(old) - array['paid_amount', 'updated_at'];
    v_new_other := to_jsonb(new) - array['paid_amount', 'updated_at'];

    if v_new_other is distinct from v_old_other then
      raise exception 'Delivered job is locked; only paid_amount may increase for remaining balance.';
    end if;

    v_amount_cap := coalesce(old.final_amount, old.estimate);
    if new.paid_amount is null or new.paid_amount <= old.paid_amount then
      raise exception 'Payment amount on a Delivered job can only increase.';
    end if;
    if new.paid_amount > v_amount_cap then
      raise exception 'paid_amount cannot exceed final_amount.';
    end if;

    return new;
  end if;

  -- 4. Active jobs: paid_amount may never exceed effective total (final_amount or estimate)
  v_amount_cap := coalesce(new.final_amount, new.estimate);
  if new.paid_amount is not null and new.paid_amount > v_amount_cap then
    raise exception 'paid_amount cannot exceed total cost.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_job_record_safety on public.jobs;
create trigger trg_enforce_job_record_safety
  before update on public.jobs
  for each row
  execute function public.enforce_job_record_safety();

-- 3. Secure Public Tracking RPC (Read-Only, Limited Fields Only, NEVER bypasses phone check):
--    - Requires exact Job ID AND matching last 10 numeric digits of customer_phone (+91, 91, 0 prefixes all work).
--    - Jobs with customer_data_deleted_at set have customer_phone cleared, so they ALWAYS return 0 rows ("Job not found")
--      without a matching mobile number.
--    - Returns ONLY job_no, shop_name, status, problem, delivery_date, balance, masked_phone, updated_at.
--      (NO estimate, final_amount, paid_amount, customer_name, raw customer_phone, notes, serial_no, or profit)
drop function if exists public.track_job(text, text);
create or replace function public.track_job(p_job_code text, p_phone text default '')
returns table (
  job_no text,
  shop_name text,
  status text,
  problem text,
  delivery_date date,
  balance numeric,
  masked_phone text,
  updated_at timestamptz
)
language sql
security definer
set search_path = public
as $$
  select
    j.job_no,
    s.shop_name,
    j.status,
    j.problem,
    j.delivery_date,
    greatest(0, coalesce(j.final_amount, j.estimate, 0) - coalesce(j.paid_amount, 0)) as balance,
    '******' || right(regexp_replace(coalesce(j.customer_phone, ''), '[^0-9]', '', 'g'), 4) as masked_phone,
    j.updated_at
  from public.jobs j
  join public.shops s on s.id = j.shop_id
  where upper(j.job_no) = upper(trim(p_job_code))
    and j.customer_data_deleted_at is null
    and j.customer_phone is not null
    and char_length(right(regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'), 10)) = 10
    and right(regexp_replace(j.customer_phone, '[^0-9]', '', 'g'), 10)
        = right(regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'), 10)
  limit 1;
$$;

revoke all on function public.track_job(text, text) from public;
grant execute on function public.track_job(text, text) to anon, authenticated;

-- 4. Waitlist emails (insert-only for public visitors)
create table if not exists public.waitlist (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email ~* '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$'),
  shop_category text default 'Other',
  created_at timestamptz not null default now()
);

alter table public.waitlist enable row level security;

create policy "Public can join waitlist"
  on public.waitlist for insert
  with check (true);
