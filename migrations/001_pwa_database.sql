-- Migration: PWA app database
-- Run in Supabase SQL editor (PWA project)

-- 1. Main onboarding record (replaces/extends your existing hosted_users)
create table if not exists public.hosted_users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  name text not null,                          -- Bot Owner Nickname
  phone text,
  company text,
  preferred_bot text,                          -- custom bot name OR 'EsportBettingBot Standard'
  bot_name_custom text,                        -- null if standard name kept
  twitch_channel text,                         -- Twitch Community name
  twitch_user_id text,                         -- from OAuth
  twitch_login text,                           -- from OAuth
  twitch_access_token text,                    -- encrypted at rest ideally
  twitch_refresh_token text,
  bot_character text check (bot_character in ('simple','coach','betting-high')),
  server_host text check (server_host in ('EU','NA','APAC-NORTH','APAC-SOUTH')),
  pool_mode text check (pool_mode in ('universal','selfhosted')),
  wiki_approved boolean not null default false,
  setup_completed_at timestamptz,
  supabase_user_id uuid,
  created_at timestamptz not null default now()
);

-- 2. Virtual currency wallet (auto-created on onboarding complete)
create table if not exists public.wallets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.hosted_users(id) on delete cascade,
  currency_code text not null default 'EBC',   -- EsportBettingBot Credits
  balance numeric(18,4) not null default 0 check (balance >= 0),
  created_at timestamptz not null default now(),
  unique(user_id, currency_code)
);

-- 3. Ledger for audit trail
create table if not exists public.wallet_ledger (
  id uuid primary key default gen_random_uuid(),
  wallet_id uuid not null references public.wallets(id) on delete cascade,
  amount numeric(18,4) not null,
  reason text not null,
  created_at timestamptz not null default now()
);

-- 4. Onboarding progress (so users can resume if they close the tab)
create table if not exists public.onboarding_sessions (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  current_step int not null default 1,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Helpful indexes
create index if not exists idx_hosted_users_email on public.hosted_users(email);
create index if not exists idx_wallets_user on public.wallets(user_id);
