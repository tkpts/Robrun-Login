create table if not exists public.app_users (
  id uuid primary key,
  username text not null unique check (username ~ '^[A-Za-z0-9_.-]{3,32}$'),
  password_hash text not null,
  role text not null default 'user' check (role in ('user', 'admin')),
  active boolean not null default true,
  banned boolean not null default false,
  banned_at timestamptz,
  banned_reason text not null default '',
  created_at timestamptz not null default now()
);

alter table public.app_users enable row level security;

-- This application accesses accounts only from server.js using the Supabase
-- secret/service key. Do not grant these privileges to anon or authenticated;
-- browser clients never access this table directly.
grant select, insert, update on table public.app_users to service_role;
