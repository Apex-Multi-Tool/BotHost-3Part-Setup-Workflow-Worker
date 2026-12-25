-- Migration: Hosted Bots database
-- Run in Supabase SQL editor (Hosted Bots project)

create table if not exists public.hosted_bot_configs (
  id uuid primary key default gen_random_uuid(),
  user_email text not null unique,             -- link back to PWA user
  user_id uuid,                                -- PWA hosted_users.id
  bot_name text not null,
  bot_character text check (bot_character in ('simple','coach','betting-high')),
  server_host text check (server_host in ('EU','NA','APAC-NORTH','APAC-SOUTH')),
  pool_mode text check (pool_mode in ('universal','selfhosted')),
  twitch_channel text not null,
  twitch_user_id text,
  twitch_access_token text,
  twitch_refresh_token text,
  status text not null default 'pending' check (status in ('pending','provisioning','active','suspended')),
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_bot_configs_email on public.hosted_bot_configs(user_email);
create index if not exists idx_bot_configs_status on public.hosted_bot_configs(status);
