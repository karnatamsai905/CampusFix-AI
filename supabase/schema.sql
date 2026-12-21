-- CampusFix AI - Supabase PostgreSQL Schema
-- Run this entire script in the Supabase SQL Editor.
-- It is idempotent-friendly and safe to re-run.

create extension if not exists pgcrypto;

-- 1. User profiles table (synced automatically from auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  role text not null default 'student' check (role in ('student', 'admin')),
  created_at timestamptz not null default now()
);

-- 2. Maintenance tickets table
create table if not exists public.tickets (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references auth.users(id) on delete cascade,
  hostel_block text not null,
  room_no text not null,
  description text not null,
  category text not null check (
    category in ('plumbing', 'electrical', 'internet', 'carpentry', 'safety', 'cleanliness', 'other')
  ),
  urgency int not null check (urgency between 1 and 5),
  priority_label text not null check (
    priority_label in ('low', 'medium', 'high', 'critical')
  ),
  ai_summary text not null,
  duplicate_of uuid references public.tickets(id) on delete set null,
  duplicate_reason text,
  sla_due_at timestamptz not null,
  status text not null default 'open' check (
    status in ('open', 'in_progress', 'resolved')
  ),
  created_at timestamptz not null default now()
);

-- 3. Performance indexes
create index if not exists idx_tickets_hostel_block_status
  on public.tickets (hostel_block, status);

create index if not exists idx_tickets_created_by
  on public.tickets (created_by);

create index if not exists idx_tickets_sla_due_at
  on public.tickets (sla_due_at);

-- 4. Automatically create a 'student' profile when a new auth user signs up
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, role)
  values (new.id, coalesce(new.email, ''), 'student')
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 5. Non-recursive admin role helper for RLS policies
create or replace function public.is_admin()
returns boolean
language sql
security definer
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'admin'
  );
$$;

-- 6. Row Level Security (RLS)
alter table public.profiles enable row level security;
alter table public.tickets enable row level security;

-- Drop existing policies first so this script can be re-run cleanly
drop policy if exists "profiles_select_own_or_admin" on public.profiles;
drop policy if exists "tickets_select_own_or_admin" on public.tickets;

-- Profiles: users can read their own profile; admins can read all profiles
create policy "profiles_select_own_or_admin"
  on public.profiles
  for select
  using (auth.uid() = id or public.is_admin());

-- Tickets: students can read their own tickets; admins can read all tickets
create policy "tickets_select_own_or_admin"
  on public.tickets
  for select
  using (auth.uid() = created_by or public.is_admin());

-- Note: Intentionally NO client INSERT/UPDATE/DELETE policies on profiles or tickets.
-- All ticket mutations and triage run exclusively through the Express server using
-- the server-only Supabase secret key.

-- ---------------------------------------------------------------------------
-- Optional: Promote an existing test account to Warden Admin role.
-- Sign up that account in the app first, then uncomment and run:
--
-- update public.profiles
-- set role = 'admin'
-- where email = 'warden@campus.edu';
-- ---------------------------------------------------------------------------

