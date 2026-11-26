create table pesca.analytics_events (
  id uuid primary key,
  name text not null,
  visitor_id uuid not null,
  session_id uuid not null,
  occurred_at timestamptz not null,
  ingested_at timestamptz not null default statement_timestamp(),
  page_path text not null check (page_path = '/'),
  section text,
  properties jsonb not null,
  schema_version smallint not null check (schema_version = 1),
  constraint analytics_event_shape check (
    (name = 'page_viewed' and section is null and properties = '{}'::jsonb
      and substr(id::text, 15, 1) = '4')
    or (name = 'session_activity' and section is null and
      case when jsonb_typeof(properties->'activeSeconds') = 'number' then
        properties = jsonb_build_object('activeSeconds', properties->'activeSeconds')
        and (properties->>'activeSeconds') ~ '^([1-9]|1[0-5])$'
        else false end and substr(id::text, 15, 1) = '4')
    or (name = 'rsvp_completed' and section is not distinct from 'presenca'
      and properties = '{}'::jsonb and substr(id::text, 15, 1) = '8')
  )
);

create index analytics_events_name_occurred on pesca.analytics_events (name, occurred_at desc);
create index analytics_events_visitor_occurred on pesca.analytics_events (visitor_id, occurred_at);
create index analytics_events_session_occurred on pesca.analytics_events (session_id, occurred_at);
create index analytics_events_ingested on pesca.analytics_events (ingested_at desc);

-- One global bucket across application instances. No IPs or identity keys are stored here.
create table pesca.analytics_ingestion_limit (
  singleton boolean primary key default true check (singleton),
  window_start timestamptz not null,
  requests integer not null
);

create function pesca.ingest_analytics_events(p_events jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  minute_start timestamptz := date_trunc('minute', clock_timestamp());
  inserted integer;
begin
  if jsonb_typeof(p_events) is distinct from 'array' then
    raise exception 'invalid analytics batch';
  end if;
  if jsonb_array_length(p_events) not between 1 and 20 or octet_length(p_events::text) > 8192 then
    raise exception 'invalid analytics batch';
  end if;
  if exists (select 1 from jsonb_array_elements(p_events) as event
    where coalesce(event->>'name', '') not in ('page_viewed', 'session_activity')) then
    raise exception 'invalid browser event type';
  end if;

  insert into pesca.analytics_ingestion_limit as rate (window_start, requests)
  values (minute_start, 1)
  on conflict (singleton) do update
    set window_start = greatest(rate.window_start, excluded.window_start),
        requests = case when rate.window_start < excluded.window_start then 1 else rate.requests + 1 end
  where rate.window_start < excluded.window_start or rate.requests < 240;
  if not found then return null; end if;

  insert into pesca.analytics_events (id, name, visitor_id, session_id, occurred_at, page_path, properties, schema_version)
  select id, name, "visitorId", "sessionId", "occurredAt", "pagePath", properties, version
  from jsonb_to_recordset(p_events) as event(
    id uuid, name text, "visitorId" uuid, "sessionId" uuid, "occurredAt" timestamptz,
    "pagePath" text, properties jsonb, version smallint
  )
  on conflict (id) do nothing;
  get diagnostics inserted = row_count;
  return inserted;
end;
$$;

create function pesca.record_rsvp_completed(p_id uuid, p_visitor_id uuid, p_session_id uuid, p_occurred_at timestamptz)
returns void language sql security definer set search_path = '' as $$
  insert into pesca.analytics_events (id, name, visitor_id, session_id, occurred_at, page_path, section, properties, schema_version)
  values (p_id, 'rsvp_completed', p_visitor_id, p_session_id, p_occurred_at, '/', 'presenca', '{}'::jsonb, 1)
  on conflict (id) do nothing;
$$;

revoke all on pesca.analytics_events, pesca.analytics_ingestion_limit from public, pesca_runtime;
revoke all on function pesca.ingest_analytics_events(jsonb),
  pesca.record_rsvp_completed(uuid, uuid, uuid, timestamptz) from public, pesca_runtime;
grant execute on function pesca.ingest_analytics_events(jsonb),
  pesca.record_rsvp_completed(uuid, uuid, uuid, timestamptz) to pesca_runtime;
