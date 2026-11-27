-- Add optional metadata without rewriting historical events.
alter table pesca.analytics_events
  add column device text check (device in ('mobile', 'desktop', 'tablet', 'unknown')),
  add column attendance_confirmed boolean check (attendance_confirmed is null or name = 'rsvp_completed');

create function pesca.valid_activity_intervals(props jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  span jsonb;
  from_ms integer;
  to_ms integer;
  previous_end integer := 15000;
  total_ms integer := 0;
begin
  if jsonb_typeof(props) is distinct from 'object' or props - array['activeSeconds','intervals'] <> '{}'::jsonb
    or jsonb_typeof(props->'activeSeconds') is distinct from 'number'
    or props->>'activeSeconds' !~ '^([0-9]|1[0-5])$'
    or jsonb_typeof(props->'intervals') is distinct from 'array' then return false;
  end if;
  if jsonb_array_length(props->'intervals') not between 1 and 16 then return false; end if;
  for span in select value from jsonb_array_elements(props->'intervals') loop
    if jsonb_typeof(span) is distinct from 'object' then return false; end if;
    if span - array['fromMs','toMs','section'] <> '{}'::jsonb
      or jsonb_typeof(span->'fromMs') is distinct from 'number'
      or jsonb_typeof(span->'toMs') is distinct from 'number'
      or span->>'fromMs' !~ '^[0-9]{1,5}$' or span->>'toMs' !~ '^[0-9]{1,5}$'
      or (span ? 'section' and (jsonb_typeof(span->'section') <> 'string'
        or span->>'section' not in ('inicio','quando','onde','como','presenca','expectativas'))) then return false;
    end if;
    from_ms := (span->>'fromMs')::integer;
    to_ms := (span->>'toMs')::integer;
    if from_ms > previous_end or to_ms >= from_ms then return false; end if;
    previous_end := to_ms;
    total_ms := total_ms + from_ms - to_ms;
  end loop;
  return (props->>'activeSeconds')::integer = total_ms / 1000;
end;
$$;

alter table pesca.analytics_events
  drop constraint analytics_events_schema_version_check,
  drop constraint analytics_event_shape,
  add constraint analytics_event_shape check (
    (schema_version = 1 and (
      (name = 'page_viewed' and section is null and properties = '{}'::jsonb and substr(id::text, 15, 1) = '4')
      or (name = 'session_activity' and section is null and substr(id::text, 15, 1) = '4'
        and jsonb_typeof(properties->'activeSeconds') = 'number'
        and properties = jsonb_build_object('activeSeconds', properties->'activeSeconds')
        and (properties->>'activeSeconds') ~ '^([1-9]|1[0-5])$')
      or (name = 'rsvp_completed' and section is not distinct from 'presenca'
        and properties = '{}'::jsonb and substr(id::text, 15, 1) = '8')
      or (substr(id::text, 15, 1) = '4' and (
        pesca.valid_invitation_behavior(name, section, properties)
        or (name = 'section_revisited' and section in ('inicio','quando','onde','como','presenca','expectativas')
          and properties = '{}'::jsonb)
        or (name = 'calendar_clicked' and section is not distinct from 'quando' and properties = '{}'::jsonb)
        or (name = 'map_clicked' and section is not distinct from 'onde' and properties = '{}'::jsonb)
        or (name = 'navigation_clicked' and properties->>'source' = 'invitation'
          and pesca.valid_invitation_behavior(name, section, jsonb_set(properties, '{source}', '"cta"')))
      ))
    )) is true
    or (schema_version = 2 and name = 'session_activity' and section is null and substr(id::text, 15, 1) = '4'
      and pesca.valid_activity_intervals(properties))
  );

create function pesca.ingest_analytics_events(p_events jsonb, p_device text) returns integer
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
  if exists (select 1 from jsonb_array_elements(p_events) as event where coalesce(event->>'name', '') not in (
    'page_viewed','session_activity','section_viewed','navigation_clicked','confirmation_list_viewed',
    'confirmation_list_revealed','confirmation_list_hidden','confirmation_list_load_failed',
    'rsvp_section_viewed','rsvp_started','rsvp_submitted','rsvp_failed','playground_viewed',
    'sticker_picker_opened','sticker_selected','sticker_placed','sticker_repositioned','sticker_removed',
    'section_revisited','calendar_clicked','map_clicked'
  )) then
    raise exception 'invalid browser event type';
  end if;

  insert into pesca.analytics_ingestion_limit as rate (window_start, requests)
  values (minute_start, 1)
  on conflict (singleton) do update
    set window_start = greatest(rate.window_start, excluded.window_start),
        requests = case when rate.window_start < excluded.window_start then 1 else rate.requests + 1 end
  where rate.window_start < excluded.window_start or rate.requests < 240;
  if not found then return null; end if;

  insert into pesca.analytics_events (id, name, visitor_id, session_id, occurred_at, page_path, section, properties, schema_version, device)
  select id, name, "visitorId", "sessionId", "occurredAt", "pagePath", section, properties, version, p_device
  from jsonb_to_recordset(p_events) as event(
    id uuid, name text, "visitorId" uuid, "sessionId" uuid, "occurredAt" timestamptz,
    "pagePath" text, section text, properties jsonb, version smallint
  )
  on conflict do nothing;
  get diagnostics inserted = row_count;
  return inserted;
end;
$$;

create or replace function pesca.ingest_analytics_events(p_events jsonb) returns integer
language sql security definer set search_path = '' as $$
  select pesca.ingest_analytics_events(p_events, null);
$$;

create function pesca.record_rsvp_completed(
  p_id uuid, p_visitor_id uuid, p_session_id uuid, p_occurred_at timestamptz, p_attendance_confirmed boolean
) returns void language sql security definer set search_path = '' as $$
  insert into pesca.analytics_events
    (id, name, visitor_id, session_id, occurred_at, page_path, section, properties, schema_version, attendance_confirmed)
  values (p_id, 'rsvp_completed', p_visitor_id, p_session_id, p_occurred_at, '/', 'presenca', '{}'::jsonb, 1, p_attendance_confirmed)
  on conflict (id) do nothing;
$$;

revoke all on function pesca.valid_activity_intervals(jsonb),
  pesca.ingest_analytics_events(jsonb,text),
  pesca.record_rsvp_completed(uuid,uuid,uuid,timestamptz,boolean) from public, pesca_runtime;
grant execute on function pesca.ingest_analytics_events(jsonb,text),
  pesca.record_rsvp_completed(uuid,uuid,uuid,timestamptz,boolean) to pesca_runtime;

-- This bounded projection is for the authenticated application server only.
-- Cohort selection uses the first retained event for each browser/session pair.
create function pesca.analytics_behavioral_source(
  p_actor text, p_from date, p_to date, p_hours integer, p_grain text
) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  report_zone constant text := 'America/Sao_Paulo';
  maximum_rows constant integer := 100000;
  starts_at timestamptz;
  ends_at timestamptz;
  observed_at timestamptz := statement_timestamp();
  cutoff_at timestamptz;
  result jsonb;
begin
  if not pesca.is_organizer(p_actor) then return null; end if;
  if p_from is null or p_to is null or p_hours is null or p_grain is null
    or p_from not between date '2000-01-01' and date '9999-12-30'
    or p_to not between p_from and date '9999-12-30' or p_to - p_from > 30
    or p_hours not between 1 and 168 or p_grain not in ('day','hour')
    or (p_grain = 'hour' and p_to - p_from > 6)
  then return null; end if;
  starts_at := p_from::timestamp at time zone report_zone;
  ends_at := (p_to + 1)::timestamp at time zone report_zone;
  cutoff_at := least(observed_at, ends_at + make_interval(hours => p_hours + 24));

  with scanned as materialized (
    select id, name, visitor_id, session_id, occurred_at, ingested_at, section,
      schema_version, device, attendance_confirmed,
      case when name = 'session_activity' and schema_version = 1 then (properties->>'activeSeconds')::integer end as seconds,
      case when name = 'session_activity' and schema_version = 2 then properties->'intervals' end as intervals
    from pesca.analytics_events
    where occurred_at >= starts_at and occurred_at < cutoff_at
    limit maximum_rows + 1
  ),
  volume as (select count(*) > maximum_rows as exceeded from scanned),
  firsts as (
    select s.visitor_id, s.session_id, min(s.occurred_at) as first_at
    from scanned s cross join volume v where not v.exceeded group by s.visitor_id, s.session_id
  ),
  eligible as (
    select f.*, exists (
      select 1 from pesca.analytics_events past
      where past.visitor_id = f.visitor_id and past.session_id <> f.session_id
        and past.occurred_at < f.first_at
    ) as is_returning
    from firsts f where not exists (
      select 1 from pesca.analytics_events past
      where past.session_id = f.session_id and past.visitor_id = f.visitor_id and past.occurred_at < starts_at
    )
  ),
  sessions as (
    select e.visitor_id, e.session_id, e.first_at, e.is_returning,
      jsonb_agg(jsonb_build_object(
        'name', s.name, 'at', floor(extract(epoch from s.occurred_at) * 1000),
        'ingestedAt', floor(extract(epoch from s.ingested_at) * 1000),
        'section', s.section, 'attendance', s.attendance_confirmed, 'device', s.device,
        'seconds', s.seconds, 'intervals', s.intervals
      ) order by s.occurred_at, s.ingested_at, s.id) as events
    from eligible e join scanned s using (visitor_id, session_id)
    group by e.visitor_id, e.session_id, e.first_at, e.is_returning
  ),
  buckets as (
    select day at time zone report_zone as instant
      from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') day where p_grain = 'day'
    union all
    select hour as instant
      from generate_series(starts_at, ends_at - interval '1 hour', interval '1 hour') hour where p_grain = 'hour'
  )
  select case when v.exceeded then jsonb_build_object('status','too_large')
    else jsonb_build_object(
      'status','ok', 'from', floor(extract(epoch from starts_at) * 1000),
      'to', floor(extract(epoch from ends_at) * 1000), 'cutoff', floor(extract(epoch from cutoff_at) * 1000),
      'buckets', (select jsonb_agg(floor(extract(epoch from instant) * 1000) order by instant) from buckets),
      'sessions', (select coalesce(jsonb_agg(jsonb_build_object(
        'visitor', visitor_id, 'session', session_id, 'returning', is_returning, 'events', events
      ) order by first_at, visitor_id, session_id), '[]'::jsonb) from sessions)
    ) end into result
  from volume v;
  return result;
end;
$$;

revoke all on function pesca.analytics_behavioral_source(text,date,date,integer,text) from public, pesca_runtime;
grant execute on function pesca.analytics_behavioral_source(text,date,date,integer,text) to pesca_runtime;
