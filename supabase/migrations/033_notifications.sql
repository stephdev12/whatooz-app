-- Notifications on phones and computers, and the reports sent by a connected AI.

-- 1. DEVICES that accepted notifications. Read and written by the server only.
create table push_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  name text not null,
  created_at timestamptz not null default now(),
  seen_at timestamptz not null default now()
);
create index push_devices_user on push_devices (user_id);
alter table push_devices enable row level security;
revoke all on push_devices from anon, authenticated;
grant all on push_devices to service_role;

-- 2. CHOICES: what a member does not want to hear about, in this workspace
alter table organization_members add column muted_notices text[] not null default '{}';

-- 3. RECIPIENTS of a notice: one person, or everyone whose role is concerned
create or replace function notice_devices(p_org uuid, p_kind text, p_roles text[], p_only uuid default null, p_except uuid default null)
returns table (id uuid, endpoint text, p256dh text, auth text)
language sql stable security definer set search_path = public as $$
  select d.id, d.endpoint, d.p256dh, d.auth
    from organization_members m
    join push_devices d on d.user_id = m.user_id
   where m.organization_id = p_org
     and m.role = any (p_roles)
     and not (p_kind = any (m.muted_notices))
     and (p_only is null or m.user_id = p_only)
     and (p_except is null or m.user_id <> p_except);
$$;
revoke execute on function notice_devices(uuid, text, text[], uuid, uuid) from public, anon, authenticated;
grant execute on function notice_devices(uuid, text, text[], uuid, uuid) to service_role;

-- 4. REPORTS written by the AI a member connected: for them alone, or for the team
create table reports (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  for_team boolean not null default false,
  source text not null,
  title text not null,
  body text not null,
  created_at timestamptz not null default now()
);
create index reports_recent on reports (organization_id, created_at desc);
alter table reports enable row level security;
revoke all on reports from anon, authenticated;
grant select, delete on reports to authenticated;
grant all on reports to service_role;
create policy reports_select on reports for select to authenticated
  using (organization_id in (select get_user_organizations()) and (for_team or user_id = auth.uid()));
create policy reports_delete on reports for delete to authenticated
  using (organization_id in (select get_user_organizations()) and (user_id = auth.uid() or (for_team and has_org_role(organization_id, 'ADMIN'))));
