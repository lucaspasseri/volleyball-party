-- The singleton holds the only public pointer. Runtime can edit its event's
-- configuration through an authorized function, while activation is owner-only.
create function pesca.valid_event_timezone(zone text) returns boolean
language sql stable set search_path = '' as $$
  select zone ~ '^(UTC|[A-Za-z_]+/[A-Za-z0-9_+/-]+)$'
    and exists (select 1 from pg_catalog.pg_timezone_names where name = zone);
$$;

create table pesca.events (
  id uuid primary key default gen_random_uuid(),
  revision integer not null default 1 check (revision > 0),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  organizer_name text not null check (char_length(btrim(organizer_name)) between 1 and 60),
  age integer not null check (age between 1 and 150),
  starts_at timestamptz not null check (isfinite(starts_at)),
  ends_at timestamptz not null check (isfinite(ends_at) and ends_at > starts_at),
  timezone text not null check (char_length(timezone) <= 80 and pesca.valid_event_timezone(timezone)),
  location_name text not null check (char_length(btrim(location_name)) between 1 and 100),
  city text not null check (char_length(btrim(city)) between 1 and 100),
  meeting_point text check (char_length(btrim(meeting_point)) between 1 and 160),
  nearby_reference text check (char_length(btrim(nearby_reference)) between 1 and 160),
  latitude double precision check (latitude between -90 and 90),
  longitude double precision check (longitude between -180 and 180),
  welcome_message text not null check (char_length(btrim(welcome_message)) between 1 and 500),
  court_count integer not null check (court_count between 0 and 20),
  shade_message text not null check (char_length(btrim(shade_message)) between 1 and 500),
  bring_message text not null check (char_length(btrim(bring_message)) between 1 and 500),
  rsvp_enabled boolean not null,
  rsvp_deadline timestamptz check (isfinite(rsvp_deadline) and rsvp_deadline <= starts_at),
  check ((latitude is null) = (longitude is null))
);

insert into pesca.events (
  id, name, organizer_name, age, starts_at, ends_at, timezone, location_name, city,
  latitude, longitude, welcome_message, court_count, shade_message, bring_message, rsvp_enabled
) values (
  '8a000000-0000-4000-8000-000000000001', 'Vôlei do Pesca', 'Pesca', 36,
  '2027-01-07T09:00:00-03:00', '2027-01-07T17:00:00-03:00', 'America/Sao_Paulo',
  'Praia de Copacabana', 'Rio de Janeiro', -22.9711, -43.1822,
  'Espero que possamos ter um dia saudável e divertido de praia.', 2,
  'Pretendo levar um gazebo e uns coolers para nossa hidratação.',
  'Traga suas roupas de praia, não esqueça de passar o protetor solar e aproveite o dia de praia!', true
);

create table pesca.active_event (
  singleton boolean primary key default true check (singleton),
  event_id uuid not null references pesca.events(id)
);
insert into pesca.active_event(event_id) values ('8a000000-0000-4000-8000-000000000001');

create function pesca.active_event_configuration() returns jsonb
language sql stable security definer set search_path = '' set timezone = 'UTC' as $$
  select to_jsonb(e) from pesca.events e join pesca.active_event a on a.event_id = e.id;
$$;

-- Scope reads to the intended event snapshot. Writers take a shared lock on
-- the pointer until commit, so a switchover and a guest write cannot cross.
create function pesca.use_active_event(expected uuid, writing boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare active_id uuid;
begin
  if writing then
    select event_id into active_id from pesca.active_event for share;
  else
    select event_id into active_id from pesca.active_event;
  end if;
  if active_id is null or active_id is distinct from expected then return false; end if;
  perform set_config('pesca.event_id', active_id::text, true);
  return true;
end;
$$;

-- The web server supplies a transaction-local scope. Owner tools may set it
-- explicitly for historical queries. Runtime has execute-only data access.
create function pesca.current_event_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select case when session_user = current_user then
    coalesce(nullif(current_setting('pesca.event_id', true), '')::uuid, event_id)
    else event_id end
  from pesca.active_event;
$$;

-- Allow the previous release's context-free SQL writers during rollout of the
-- seeded event. After the first switch only explicitly scoped writes succeed.
create function pesca.lock_event_for_write() returns boolean
language sql volatile security definer set search_path = '' as $$
  select pesca.use_active_event(coalesce(nullif(current_setting('pesca.event_id', true), '')::uuid,
    '8a000000-0000-4000-8000-000000000001'), true);
$$;

revoke all on pesca.events, pesca.active_event from public, pesca_runtime;
revoke all on function pesca.valid_event_timezone(text), pesca.current_event_id(),
  pesca.active_event_configuration(), pesca.use_active_event(uuid,boolean),
  pesca.lock_event_for_write() from public, pesca_runtime;
grant execute on function pesca.active_event_configuration(), pesca.use_active_event(uuid,boolean) to pesca_runtime;
