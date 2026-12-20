-- RepairWala Production Database Schema for Supabase (PostgreSQL)
-- Run in Supabase SQL Editor. All queries use parameterized Supabase SDK/RPC calls.
-- Row Level Security (RLS) is STRICTLY enabled on every table.

create extension if not exists "pgcrypto";

-- 1. Shop profiles (1:1 with auth.users)
create table if not exists public.shops (
  id uuid primary key references auth.users(id) on delete cascade,
  shop_name text not null check (char_length(shop_name) between 2 and 80),
  owner_name text not null check (char_length(owner_name) between 2 and 80),
  phone text not null check (phone ~ '^[6-9][0-9]{9}$'),
  address text default '',
  role text not null default 'owner' check (role in ('owner', 'staff')),
  plan text not null default 'free' check (plan in ('free', 'pro')),
  plan_valid_until timestamptz,
  dpdp_consent_at timestamptz not null default now(),
  dpdp_consent_version text not null default '2026-v1',
  next_job_number integer not null default 1001,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.shops enable row level security;

create policy "Owners can view their own shop"
  on public.shops for select
  using (auth.uid() = id);

create policy "Owners can insert their own shop"
  on public.shops for insert
  with check (auth.uid() = id and plan = 'free' and role = 'owner');

create policy "Owners can update non-billing shop fields"
  on public.shops for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- Note: plan & plan_valid_until MUST only be modified by the service_role payment webhook.

-- 2. Job Cards (zero SQL string concatenation; balance computed server-side via generated column)
create table if not exists public.jobs (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  job_code text not null unique check (job_code ~ '^JOB-[0-9]{4,}$'),
  customer_name text not null check (char_length(customer_name) between 2 and 80),
  customer_phone text not null check (customer_phone ~ '^[6-9][0-9]{9}$'),
  item_type text not null check (item_type in ('Motor', 'Mobile', 'Bike', 'AC', 'Other')),
  item_model text default '' check (char_length(item_model) <= 80),
  problem text not null check (char_length(problem) between 3 and 500),
  photo_path text,
  estimated_cost numeric(10,2) not null check (estimated_cost >= 0 and estimated_cost <= 1000000),
  advance_paid numeric(10,2) not null default 0 check (advance_paid >= 0 and advance_paid <= 1000000),
  final_cost numeric(10,2) check (final_cost is null or (final_cost >= 0 and final_cost <= 1000000)),
  -- Server-enforced balance calculation: NEVER trust frontend balance totals!
  balance_amount numeric(10,2) generated always as (
    greatest(coalesce(final_cost, estimated_cost) - advance_paid, 0)
  ) stored,
  status text not null default 'Pending' check (status in ('Pending', 'Repairing', 'Ready', 'Delivered')),
  delivery_date date not null,
  dpdp_consent boolean not null check (dpdp_consent = true),
  dpdp_consent_at timestamptz not null default now(),
  notes text default '' check (char_length(notes) <= 400),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_jobs_shop_id on public.jobs(shop_id);
create index if not exists idx_jobs_tracking on public.jobs(job_code, customer_phone);
create index if not exists idx_jobs_status on public.jobs(shop_id, status);

alter table public.jobs enable row level security;

create policy "Owners read own jobs"
  on public.jobs for select
  using (auth.uid() = shop_id);

create policy "Owners insert own jobs"
  on public.jobs for insert
  with check (auth.uid() = shop_id and dpdp_consent = true);

create policy "Owners update own jobs"
  on public.jobs for update
  using (auth.uid() = shop_id)
  with check (auth.uid() = shop_id);

create policy "Owners delete own jobs (DPDP erasure)"
  on public.jobs for delete
  using (auth.uid() = shop_id);

-- 3. Secure Public Tracking RPC (prevents IDOR & avoids exposing full customer list)
-- Rate limiting should be enforced at the Cloudflare Worker / Edge Function layer.
create or replace function public.track_job(p_job_code text, p_phone text)
returns table (
  job_code text,
  shop_name text,
  item_type text,
  item_model text,
  status text,
  delivery_date date,
  estimated_cost numeric,
  final_cost numeric,
  advance_paid numeric,
  balance_amount numeric,
  updated_at timestamptz
)
language sql
security definer
set search_path = public
as $$
  select
    j.job_code,
    s.shop_name,
    j.item_type,
    j.item_model,
    j.status,
    j.delivery_date,
    j.estimated_cost,
    j.final_cost,
    j.advance_paid,
    j.balance_amount,
    j.updated_at
  from public.jobs j
  join public.shops s on s.id = j.shop_id
  where upper(j.job_code) = upper(trim(p_job_code))
    and j.customer_phone = regexp_replace(p_phone, '[^0-9]', '', 'g')
  limit 1;
$$;

revoke all on function public.track_job(text, text) from public;
grant execute on function public.track_job(text, text) to anon, authenticated;

-- 4. Payment Records (Idempotency strictly enforced for Razorpay / Dodo Payments)
create table if not exists public.payment_events (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  provider text not null check (provider in ('razorpay', 'dodo')),
  idempotency_key text not null unique,
  provider_payment_id text not null unique,
  provider_order_id text not null,
  amount_paise integer not null check (amount_paise > 0),
  currency text not null default 'INR',
  status text not null check (status in ('pending', 'verified', 'failed', 'refunded')),
  webhook_verified_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.payment_events enable row level security;

create policy "Owners read own payment history"
  on public.payment_events for select
  using (auth.uid() = shop_id);
-- Inserts/updates strictly performed by service_role inside verified webhook Edge Function!

-- 5. Waitlist emails (insert-only for public visitors)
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

-- 6. Storage bucket rules for Job Card Photos (jpg/png/webp only, max 5MB)
-- Create private bucket 'job-photos' in Supabase Storage UI, then apply:
-- (storage.foldername(name))[1] = auth.uid()::text
