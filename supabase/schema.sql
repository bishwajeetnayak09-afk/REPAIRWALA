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
  job_no text not null check (job_no ~ '^JOB-[0-9]{4,}$'),
  customer_name text not null check (char_length(customer_name) between 2 and 80),
  customer_phone text not null check (customer_phone ~ '^[6-9][0-9]{9}$'),
  item text not null check (char_length(item) between 1 and 120),
  problem text not null check (char_length(problem) between 3 and 500),
  status text not null default 'Pending' check (status in ('Pending', 'Repairing', 'Ready', 'Delivered')),
  estimate numeric(10,2) not null default 0 check (estimate >= 0 and estimate <= 1000000),
  final_amount numeric(10,2) check (final_amount is null or (final_amount >= 0 and final_amount <= 1000000)),
  paid_amount numeric(10,2) not null default 0 check (paid_amount >= 0 and paid_amount <= 1000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (shop_id, job_no)
);

create index if not exists idx_jobs_shop_id on public.jobs(shop_id);
create index if not exists idx_jobs_tracking on public.jobs(job_no, customer_phone);
create index if not exists idx_jobs_status on public.jobs(shop_id, status);

alter table public.jobs enable row level security;

create policy "Owners read own jobs"
  on public.jobs for select
  using (
    exists (
      select 1 from public.shops s
      where s.id = jobs.shop_id and s.owner_id = auth.uid()
    )
  );

create policy "Owners insert own jobs"
  on public.jobs for insert
  with check (
    exists (
      select 1 from public.shops s
      where s.id = jobs.shop_id and s.owner_id = auth.uid()
    )
  );

create policy "Owners update own jobs"
  on public.jobs for update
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

create policy "Owners delete own jobs"
  on public.jobs for delete
  using (
    exists (
      select 1 from public.shops s
      where s.id = jobs.shop_id and s.owner_id = auth.uid()
    )
  );

-- 3. Secure Public Tracking RPC (prevents IDOR & avoids exposing full customer list)
create or replace function public.track_job(p_job_code text, p_phone text)
returns table (
  job_no text,
  shop_name text,
  item text,
  status text,
  estimate numeric,
  final_amount numeric,
  paid_amount numeric,
  updated_at timestamptz
)
language sql
security definer
set search_path = public
as $$
  select
    j.job_no,
    s.shop_name,
    j.item,
    j.status,
    j.estimate,
    j.final_amount,
    j.paid_amount,
    j.updated_at
  from public.jobs j
  join public.shops s on s.id = j.shop_id
  where upper(j.job_no) = upper(trim(p_job_code))
    and j.customer_phone = regexp_replace(p_phone, '[^0-9]', '', 'g')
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
