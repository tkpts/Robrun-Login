begin;
create table if not exists public.planner_progress (
 user_id uuid references public.app_users on delete cascade,
 name text not null, value jsonb not null, revision integer not null check(revision > 0),
 primary key(user_id,name)
);
create table if not exists public.scanner_feedback (
 user_id uuid references public.app_users on delete cascade, id uuid not null,
 created_at timestamptz not null default now(), report jsonb not null,
 primary key(user_id,id)
);
create index if not exists scanner_feedback_created on public.scanner_feedback(created_at desc);
create table if not exists public.admin_audit (
 id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(),
 actor uuid not null, target uuid not null, fields text[] not null
);
alter table public.planner_progress enable row level security;
alter table public.scanner_feedback enable row level security;
alter table public.admin_audit enable row level security;
revoke all on public.planner_progress, public.scanner_feedback, public.admin_audit from public, anon, authenticated;
grant select, insert, update on public.planner_progress to service_role;
grant select, insert on public.scanner_feedback to service_role;
grant insert on public.admin_audit to service_role;
commit;
