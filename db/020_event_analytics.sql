alter table pesca.analytics_events
  add column event_id uuid not null default '8a000000-0000-4000-8000-000000000001' references pesca.events(id);
alter table pesca.analytics_events alter column event_id set default pesca.current_event_id();

drop index pesca.analytics_session_exposure_once;
create unique index analytics_session_exposure_once on pesca.analytics_events(event_id, session_id, name, section)
  where name in ('section_viewed', 'rsvp_section_viewed', 'rsvp_started', 'playground_viewed', 'confirmation_list_viewed');
create index analytics_events_event_occurred on pesca.analytics_events(event_id, occurred_at);
create index analytics_events_event_visitor on pesca.analytics_events(event_id, visitor_id, occurred_at);
create index analytics_events_event_session on pesca.analytics_events(event_id, session_id, occurred_at);

-- Preserve existing publications and queued repairs. Dates are measured in the
-- established reporting zone, independent of the invitation's editable zone.
alter table pesca.analytics_daily
  add column event_id uuid not null default '8a000000-0000-4000-8000-000000000001' references pesca.events(id),
  drop constraint analytics_daily_pkey, add primary key (day, event_id);
alter table pesca.analytics_dirty_days
  add column event_id uuid not null default '8a000000-0000-4000-8000-000000000001' references pesca.events(id),
  drop constraint analytics_dirty_days_pkey, add primary key (day, event_id);
alter table pesca.analytics_daily alter column event_id drop default;
alter table pesca.analytics_dirty_days alter column event_id drop default;
create index analytics_daily_event_day on pesca.analytics_daily(event_id, day);
create index analytics_dirty_days_event_day on pesca.analytics_dirty_days(event_id, day);

-- Silver. Keep the source ID and both instants. Historical optional values stay nullable.
create or replace view pesca.analytics_event_fact as
select id, name, visitor_id, session_id, occurred_at, ingested_at,
  (occurred_at at time zone 'America/Sao_Paulo')::date as day,
  section, schema_version, device, attendance_confirmed,
  case when name = 'session_activity' and schema_version = 1
    then (properties->>'activeSeconds')::integer end as legacy_activity_seconds,
  case when name = 'session_activity' and schema_version = 2
    then properties->'intervals' end as activity,
  properties->>'stickerId' as sticker,
  properties->>'collectionId' as collection, event_id
from pesca.analytics_events
where occurred_at >= timestamp '2000-01-01' at time zone 'America/Sao_Paulo'
  and occurred_at < timestamp '9999-12-31' at time zone 'America/Sao_Paulo';

create or replace function pesca.ingest_analytics_events(p_events jsonb, p_device text) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  minute_start timestamptz := date_trunc('minute', clock_timestamp());
  inserted integer;
begin
  if not pesca.lock_event_for_write() then return -1; end if;
  if jsonb_typeof(p_events) is distinct from 'array' then
    raise exception 'invalid analytics batch';
  end if;
  if jsonb_array_length(p_events) not between 1 and 20 or octet_length(p_events::text) > 16384 then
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

create or replace function pesca.analytics_spatial_report(
  p_actor text, p_from date, p_to date, p_scene text,
  p_event text, p_collection text, p_sticker text, p_zone text
) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  report_zone constant text := 'America/Sao_Paulo';
  minimum_visitors constant integer := 3;
  grid_columns constant integer := 24;
  grid_rows constant integer := 16;
  starts_at timestamptz;
  ends_at timestamptz;
  result jsonb;
begin
  if not pesca.is_organizer(p_actor) then return null; end if;
  if p_from is null or p_to is null
    or p_from not between date '2000-01-01' and date '9999-12-30'
    or p_to not between p_from and date '9999-12-30'
  then return null; end if;
  if p_to - p_from > 365
    or not exists (select 1 from pesca.analytics_spatial_zones where scene = p_scene)
    or (p_event is not null and p_event not in ('sticker_selected','sticker_placed','sticker_repositioned','sticker_removed'))
    or (p_zone is not null and not exists (select 1 from pesca.analytics_spatial_zones where scene = p_scene and id = p_zone))
  then return null; end if;
  starts_at := p_from::timestamp at time zone report_zone;
  ends_at := (p_to + 1)::timestamp at time zone report_zone;

  with period_events as materialized (
    select id, name, visitor_id, session_id, occurred_at, ingested_at,
      properties->>'stickerId' as sticker, properties->>'collectionId' as collection,
      properties->>'placementId' as placement,
      (properties->>'x')::float8 as x, (properties->>'y')::float8 as y,
      (properties->>'previousX')::float8 as previous_x, (properties->>'previousY')::float8 as previous_y
    from pesca.analytics_events
    where event_id = pesca.current_event_id() and name in ('sticker_selected','sticker_placed','sticker_repositioned','sticker_removed')
      and properties->>'scene' = p_scene and occurred_at >= starts_at and occurred_at < ends_at
  ),
  historical as materialized (
    select *, pesca.analytics_spatial_zone(p_scene, point(x, y)) as zone,
      pesca.analytics_spatial_zone(p_scene, point(previous_x, previous_y)) as origin
    from period_events
    where (p_event is null or name = p_event)
      and (p_collection is null or collection = p_collection)
      and (p_sticker is null or sticker = p_sticker)
  ),
  filtered as materialized (
    select * from historical where p_zone is null or zone = p_zone
  ),
  latest_events as (
    -- Resolve the latest observation before applying sticker, zone or event
    -- filters so an old position cannot reappear when a newer one is filtered out.
    select distinct on (visitor_id, placement) *
    from period_events
    where placement is not null and name <> 'sticker_selected'
      and (p_event is null or p_event in ('sticker_placed', 'sticker_repositioned'))
    order by visitor_id, placement, occurred_at desc,
      case name when 'sticker_removed' then 0 when 'sticker_repositioned' then 1 else 2 end,
      ingested_at desc, id desc
  ),
  map_positions as (
    select name as layer, visitor_id, x, y from filtered where x is not null
    union all
    select 'latest', visitor_id, x, y from latest_events
    where x is not null and (p_event is null or name = p_event)
      and (p_collection is null or collection = p_collection)
      and (p_sticker is null or sticker = p_sticker)
      and (p_zone is null or pesca.analytics_spatial_zone(p_scene, point(x, y)) = p_zone)
  ),
  cells as (
    select layer, least(floor(x * grid_columns)::int, grid_columns - 1) as col,
      least(floor(y * grid_rows)::int, grid_rows - 1) as row, count(*) as total
    from map_positions group by 1, 2, 3 having count(distinct visitor_id) >= minimum_visitors
  ),
  participation as (
    select count(distinct visitor_id) as visitors, count(distinct session_id) as sessions, count(*) as interactions
    from filtered
  ),
  kinds as (
    select k.name, case when count(distinct f.visitor_id) >= minimum_visitors
      then count(f.id) end as total
    from unnest(array['sticker_selected','sticker_placed','sticker_repositioned','sticker_removed']) k(name)
    left join filtered f using (name) group by k.name
  ),
  activity as (
    select (occurred_at at time zone report_zone)::date as day, name, count(*) as total
    from filtered group by 1, 2 having count(distinct visitor_id) >= minimum_visitors
  ),
  zone_counts as (
    select zone, name, count(*) as total from filtered where zone is not null
    group by zone, name having count(distinct visitor_id) >= minimum_visitors
  ),
  transitions as (
    select origin, zone as destination, count(*) as total from filtered where origin is not null
    group by origin, zone having count(distinct visitor_id) >= minimum_visitors
  ),
  stickers as (
    select sticker as key, count(*) as total from filtered
    group by sticker having count(distinct visitor_id) >= minimum_visitors
  ),
  collections as (
    select collection as key, count(*) as total from filtered
    group by collection having count(distinct visitor_id) >= minimum_visitors
  )
  select jsonb_build_object(
    'status', case when p.visitors < minimum_visitors then 'limited' else 'ready' end,
    'visitors', case when p.visitors >= minimum_visitors then p.visitors end,
    'sessions', case when p.visitors >= minimum_visitors then p.sessions end,
    'interactions', case when p.visitors >= minimum_visitors then p.interactions end,
    'totals', (select jsonb_object_agg(name, total) from kinds),
    'grid', jsonb_build_object('columns', grid_columns, 'rows', grid_rows),
    'zones', (select jsonb_agg(jsonb_build_object('id', id, 'label', label, 'rings', rings, 'anchor', anchor)
      order by priority) from pesca.analytics_spatial_zones where scene = p_scene),
    'cells', coalesce((select jsonb_agg(to_jsonb(c) order by layer, row, col) from cells c), '[]'::jsonb),
    'activity', coalesce((select jsonb_agg(to_jsonb(a) order by day, name) from activity a), '[]'::jsonb),
    'zoneCounts', coalesce((select jsonb_agg(to_jsonb(z) order by zone, name) from zone_counts z), '[]'::jsonb),
    'transitions', coalesce((select jsonb_agg(to_jsonb(t) order by total desc, origin, destination) from transitions t), '[]'::jsonb),
    'stickers', coalesce((select jsonb_agg(to_jsonb(s) order by total desc, key) from stickers s), '[]'::jsonb),
    'collections', coalesce((select jsonb_agg(to_jsonb(c) order by total desc, key) from collections c), '[]'::jsonb)
  ) into result from participation p;
  return result;
end;
$$;

create or replace function pesca.analytics_behavioral_source(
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
    where event_id = pesca.current_event_id() and occurred_at >= starts_at and occurred_at < cutoff_at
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
      where past.event_id = pesca.current_event_id() and past.visitor_id = f.visitor_id and past.session_id <> f.session_id
        and past.occurred_at < f.first_at
    ) as is_returning
    from firsts f where not exists (
      select 1 from pesca.analytics_events past
      where past.event_id = pesca.current_event_id() and past.session_id = f.session_id and past.visitor_id = f.visitor_id and past.occurred_at < starts_at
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

create or replace function pesca.analytics_behavioral_source_v2(
  p_actor text, p_from date, p_to date, p_hours integer, p_grain text
) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  report_zone constant text := 'America/Sao_Paulo';
  maximum_rows constant integer := 100000;
  maximum_intervals constant integer := 200000;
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
    where event_id = pesca.current_event_id() and occurred_at >= starts_at and occurred_at < cutoff_at
    limit maximum_rows + 1
  ),
  volume as (
    select count(*) > maximum_rows or
      coalesce(sum(jsonb_array_length(intervals)), 0) > maximum_intervals as exceeded
    from scanned
  ),
  firsts as (
    select s.visitor_id, s.session_id, min(s.occurred_at) as first_at
    from scanned s cross join volume v where not v.exceeded group by s.visitor_id, s.session_id
  ),
  eligible as (
    select f.*, exists (
      select 1 from pesca.analytics_events past
      where past.event_id = pesca.current_event_id() and past.visitor_id = f.visitor_id and past.session_id <> f.session_id
        and past.occurred_at < f.first_at
    ) as is_returning
    from firsts f where not exists (
      select 1 from pesca.analytics_events past
      where past.event_id = pesca.current_event_id() and past.session_id = f.session_id and past.visitor_id = f.visitor_id and past.occurred_at < starts_at
    )
  ),
  sessions as (
    select e.visitor_id, e.session_id, e.first_at, e.is_returning,
      jsonb_agg(jsonb_build_array(
        s.name, floor(extract(epoch from s.occurred_at) * 1000),
        floor(extract(epoch from s.ingested_at) * 1000), s.section, s.attendance_confirmed,
        s.device, s.seconds, s.intervals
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

create or replace function pesca.analytics_health(p_actor text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  last_ingested timestamptz;
  last_occurred timestamptz;
  probe_day constant date := date '2000-01-01';
begin
  if not pesca.is_organizer(p_actor) then return null; end if;
  select ingested_at, occurred_at into last_ingested, last_occurred
  from pesca.analytics_events where event_id = pesca.current_event_id() order by ingested_at desc, id desc limit 1;
  return jsonb_build_object(
    'ingestionConfigured', has_function_privilege(session_user, 'pesca.ingest_analytics_events(jsonb,text)', 'EXECUTE'),
    'reportingReady', has_function_privilege(session_user, 'pesca.analytics_report(text,date,date,text,text)', 'EXECUTE')
      and has_function_privilege(session_user, 'pesca.analytics_spatial_report(text,date,date,text,text,text,text,text)', 'EXECUTE')
      and has_function_privilege(session_user, 'pesca.analytics_behavioral_source_v2(text,date,date,integer,text)', 'EXECUTE')
      and pesca.analytics_report(p_actor, probe_day, probe_day, 'day', null) is not null
      and pesca.analytics_spatial_report(p_actor, probe_day, probe_day, 'copacabana-v1', null, null, null, null) is not null
      and pesca.analytics_behavioral_source_v2(p_actor, probe_day, probe_day, 1, 'day') is not null,
    'lastPersistedAt', last_ingested,
    'lastPersistedOccurredAt', last_occurred
  );
end;
$$;

create or replace function pesca.analytics_mark_dirty() returns trigger
language plpgsql security definer set search_path = '' as $$
declare source_sql text;
begin
  source_sql := case tg_op
    when 'INSERT' then 'select occurred_at, event_id from new_events'
    when 'DELETE' then 'select occurred_at, event_id from old_events'
    when 'UPDATE' then 'select occurred_at, event_id from old_events union all select occurred_at, event_id from new_events'
    when 'TRUNCATE' then 'select occurred_at, event_id from pesca.analytics_events'
  end;
  execute 'insert into pesca.analytics_dirty_days as dirty(day, event_id)
    select distinct (occurred_at at time zone ''America/Sao_Paulo'')::date, event_id
    from (' || source_sql || ') source
    where occurred_at >= timestamp ''2000-01-01'' at time zone ''America/Sao_Paulo''
      and occurred_at < timestamp ''9999-12-31'' at time zone ''America/Sao_Paulo'' order by 1, 2
    on conflict (day, event_id) do update set marked_at = dirty.marked_at';
  return null;
end;
$$;

drop function pesca.analytics_daily_rollup(date[]);

create function pesca.analytics_daily_rollup(p_days date[] default null)
returns table (day date, events bigint, visitors bigint, sessions bigint, playground_interactors bigint, event_counts jsonb, event_id uuid)
language sql stable set search_path = '' as $$
  with source as materialized (
    select e.day, e.name, e.visitor_id, e.session_id, e.event_id from pesca.analytics_event_fact e where p_days is null
    union all
    select d.day, e.name, e.visitor_id, e.session_id, e.event_id
    from unnest(p_days) d(day) join pesca.analytics_event_fact e
      on e.occurred_at >= d.day::timestamp at time zone 'America/Sao_Paulo'
      and e.occurred_at < (d.day + 1)::timestamp at time zone 'America/Sao_Paulo'
  ),
  session_groups as (
    select day, event_id, visitor_id, session_id, bool_or(name in
      ('sticker_selected','sticker_placed','sticker_repositioned','sticker_removed')) as interacted
    from source group by day, event_id, visitor_id, session_id
  ),
  visitor_groups as (
    select day, event_id, visitor_id, count(*) as sessions, bool_or(interacted) as interacted
    from session_groups group by day, event_id, visitor_id
  ),
  totals as (
    select day, event_id, count(*) as visitors, sum(sessions)::bigint as sessions,
      count(*) filter (where interacted) as playground_interactors
    from visitor_groups group by day, event_id
  ),
  counts as (
    select day, event_id, sum(n)::bigint as events, jsonb_object_agg(name, n) as event_counts
    from (select day, event_id, name, count(*) as n from source group by day, event_id, name) grouped
    group by day, event_id
  )
  select counts.day, counts.events, totals.visitors, totals.sessions, totals.playground_interactors, counts.event_counts, counts.event_id
  from counts join totals using (day, event_id);
$$;

create or replace function pesca.analytics_daily_differences(p_days date[] default null)
returns setof date language sql stable set search_path = '' as $$
  with raw as materialized (
    select (occurred_at at time zone 'America/Sao_Paulo')::date as day, name, visitor_id, session_id, event_id
    from pesca.analytics_events where p_days is null
      and occurred_at >= timestamp '2000-01-01' at time zone 'America/Sao_Paulo'
      and occurred_at < timestamp '9999-12-31' at time zone 'America/Sao_Paulo'
    union all
    select d.day, name, visitor_id, session_id, event_id
    from unnest(p_days) d(day) join pesca.analytics_events e
      on e.occurred_at >= d.day::timestamp at time zone 'America/Sao_Paulo'
      and e.occurred_at < (d.day + 1)::timestamp at time zone 'America/Sao_Paulo'
  ),
  expected_counts as (
    select day, event_id, jsonb_object_agg(name, n) as counts
    from (select day, event_id, name, count(*) as n from raw group by day, event_id, name) names
    group by day, event_id
  ),
  expected as (
    select day, event_id, count(*) as events, count(distinct visitor_id) as visitors,
      count(distinct (visitor_id, session_id)) as sessions,
      count(distinct visitor_id) filter (where name in
        ('sticker_selected','sticker_placed','sticker_repositioned','sticker_removed')) as playground_interactors
    from raw group by day, event_id
  ),
  target as (select * from pesca.analytics_daily where p_days is null or day = any(p_days))
  select distinct coalesce(expected.day, target.day)
  from (expected join expected_counts using (day, event_id)) full join target using (day, event_id)
  where (expected.events, expected.visitors, expected.sessions, expected.playground_interactors, expected_counts.counts)
    is distinct from (target.events, target.visitors, target.sessions, target.playground_interactors, target.event_counts);
$$;

create or replace function pesca.analytics_publish(p_run uuid, p_batch integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  job pesca.analytics_pipeline_runs%rowtype;
  days date[];
  affected integer;
  first_day date;
  last_day date;
  output_rows bigint;
  input_rows bigint;
  details jsonb;
  finished timestamptz;
begin
  if current_setting('transaction_isolation') <> 'repeatable read' or p_batch is null or p_batch not between 1 and 366 then
    raise exception using errcode = '22023', message = 'invalid analytics publication context';
  end if;
  if not pg_try_advisory_xact_lock(hashtext('pesca.analytics_pipeline')) then
    raise exception using errcode = '55P03', message = 'analytics pipeline busy';
  end if;
  select * into job from pesca.analytics_pipeline_runs where id = p_run and status = 'running' and version = 1 for update;
  if not found then
    raise exception using errcode = '22023', message = 'invalid analytics run';
  end if;
  if job.mode <> 'incremental' and session_user <> current_user then
    raise insufficient_privilege;
  end if;
  if job.mode <> 'full' and not exists (select 1 from pesca.analytics_publication) then
    raise exception using errcode = 'P7101', message = 'analytics initial rebuild required';
  end if;
  if job.mode = 'backfill' then
    days := array(select job.from_day + n from generate_series(0, job.to_day - job.from_day) n);
  elsif job.mode = 'incremental' then
    days := array(select distinct day from pesca.analytics_dirty_days order by day limit p_batch);
    if cardinality(days) = 0 then
      details := jsonb_build_object('inputEvents', 0, 'outputRows', 0, 'affectedDays', 0, 'reconciliation', 'unchanged');
      update pesca.analytics_pipeline_runs set status = 'no_changes', finished_at = clock_timestamp(), metrics = details
        where id = p_run;
      return details || jsonb_build_object('status','no_changes');
    end if;
  end if;

  delete from pesca.analytics_daily where days is null or day = any(days);
  insert into pesca.analytics_daily (day, events, visitors, sessions, playground_interactors, event_counts, event_id, run_id)
    select rollup.*, p_run from pesca.analytics_daily_rollup(days) rollup;
  get diagnostics output_rows = row_count;
  if exists (select 1 from pesca.analytics_daily_differences(days)) then
    raise exception using errcode = 'P7102', message = 'analytics reconciliation failed';
  end if;
  select coalesce(sum(events), 0) into input_rows from pesca.analytics_daily where run_id = p_run;
  if days is null then
    select count(*), min(day), max(day) into affected, first_day, last_day
    from (select day from pesca.analytics_daily union select day from pesca.analytics_dirty_days) rebuilt;
  else
    affected := cardinality(days);
    first_day := days[1];
    last_day := days[affected];
  end if;
  delete from pesca.analytics_dirty_days where days is null or day = any(days);
  details := jsonb_build_object('inputEvents', input_rows, 'outputRows', output_rows,
    'affectedDays', affected, 'reconciliation', 'passed', 'fromDay', first_day, 'toDay', last_day);
  finished := clock_timestamp();
  begin
    insert into pesca.analytics_publication values (true, p_run, finished)
      on conflict (singleton) do update set run_id = excluded.run_id, published_at = excluded.published_at;
    update pesca.analytics_pipeline_runs set status = 'published', finished_at = finished, metrics = details where id = p_run;
  exception
    when serialization_failure or deadlock_detected or lock_not_available or query_canceled then raise;
    when others then raise exception using errcode = 'P7104', message = 'analytics publication failed';
  end;
  return details || jsonb_build_object('status','published');
end;
$$;

create or replace function pesca.analytics_daily_covered(p_from date, p_to date) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from pesca.analytics_publication)
    and not exists (select 1 from pesca.analytics_dirty_days where event_id = pesca.current_event_id() and day between p_from and p_to);
$$;

create or replace function pesca.analytics_data_state(p_actor text) returns jsonb
language sql stable security definer set search_path = '' set timezone = 'UTC' as $$
  select case when pesca.is_organizer(p_actor) then jsonb_build_object(
    'observedAt', statement_timestamp(),
    'event', (select jsonb_build_object('id', id, 'name', name, 'startsAt', starts_at, 'timezone', timezone, 'revision', revision)
      from pesca.events where id = pesca.current_event_id()),
    'latestReceipt', (select ingested_at from pesca.analytics_events
      where event_id = pesca.current_event_id() and isfinite(ingested_at) order by ingested_at desc limit 1),
    'checkpoint', (select run_id from pesca.analytics_publication),
    'publishedAt', (select published_at from pesca.analytics_publication)
  ) end;
$$;

create or replace function pesca.analytics_data_studio(p_actor text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when pesca.is_organizer(p_actor) then pesca.analytics_data_state(p_actor) || jsonb_build_object(
    'pendingDays', (select count(*) from pesca.analytics_dirty_days where event_id = pesca.current_event_id()),
    'oldestPendingAt', (select min(marked_at) from pesca.analytics_dirty_days where event_id = pesca.current_event_id()),
    'publishedRows', (select count(*) from pesca.analytics_daily where event_id = pesca.current_event_id()),
    'runs', (select coalesce(jsonb_agg(to_jsonb(j) order by started_at desc, id), '[]'::jsonb)
      from (select id, version, mode,
        case when status = 'running' and started_at < statement_timestamp() - interval '10 minutes'
          then 'interrupted' else status end as status,
        started_at, finished_at, from_day, to_day, metrics, failure,
        extract(epoch from finished_at - started_at) * 1000 as duration_ms
        from pesca.analytics_pipeline_runs order by started_at desc, id limit 25) j)
  ) end;
$$;

create or replace function pesca.analytics_daily_export(p_actor text, p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when pesca.is_organizer(p_actor)
    and p_from between date '2000-01-01' and date '9999-12-30'
    and p_to between p_from and date '9999-12-30' and p_to - p_from <= 365
  then pesca.analytics_data_state(p_actor) || case
    when not pesca.analytics_daily_covered(p_from, p_to) then jsonb_build_object('status', 'pending')
    else jsonb_build_object('status', 'ready', 'rows', coalesce((
      select jsonb_agg(jsonb_build_object('date', day, 'events', events, 'visitors', visitors, 'sessions', sessions,
        'playgroundInteractors', playground_interactors, 'eventCounts', event_counts) order by day)
      from pesca.analytics_daily where event_id = pesca.current_event_id() and day between p_from and p_to
    ), '[]'::jsonb)) end
  end;
$$;

create or replace function pesca.analytics_report(
  p_actor text, p_from date, p_to date, p_grain text, p_section text
) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  report_zone constant text := 'America/Sao_Paulo';
  starts_at timestamptz;
  ends_at timestamptz;
  result jsonb;
  use_published_timeline boolean;
begin
  if not pesca.is_organizer(p_actor) then return null; end if;
  if p_from is null or p_to is null
    or p_from not between date '2000-01-01' and date '9999-12-30'
    or p_to not between p_from and date '9999-12-30'
  then return null; end if;
  if p_to - p_from > 365
    or p_grain is null or p_grain not in ('day', 'hour')
    or (p_grain = 'hour' and p_to - p_from > 6)
    or (p_section is not null and p_section not in ('inicio','quando','onde','como','presenca','expectativas'))
  then return null; end if;
  starts_at := p_from::timestamp at time zone report_zone;
  ends_at := (p_to + 1)::timestamp at time zone report_zone;

  -- The change queue shares the source transaction and this report snapshot.
  use_published_timeline := p_grain = 'day' and p_section is null
    and pesca.analytics_daily_covered(p_from, p_to);

  select into result (
    with period_events as materialized (
      select name, visitor_id, session_id, occurred_at, section, legacy_activity_seconds,
        activity, sticker, collection
      from pesca.analytics_event_fact
      where event_id = pesca.current_event_id() and occurred_at >= starts_at and occurred_at < ends_at
    ),
    section_sessions as (
      select distinct visitor_id, session_id from period_events
      where name = 'section_viewed' and section = p_section
    ),
    events as materialized (
      select * from period_events e
      where p_section is null or exists (select 1 from section_sessions s where s.visitor_id = e.visitor_id and s.session_id = e.session_id)
    ),
    visitors as (
      select visitor_id, count(distinct session_id) as sessions,
        min(occurred_at) filter (where name = 'confirmation_list_revealed') as first_reveal,
        count(*) filter (where name = 'confirmation_list_revealed') as reveals,
        bool_or(name = 'confirmation_list_viewed') as saw_list,
        bool_or(name = 'rsvp_completed') as completed,
        bool_or(name <> 'rsvp_completed') as browser_observed,
        bool_or(name = 'playground_viewed') as saw_playground,
        bool_or(name in ('sticker_selected','sticker_placed','sticker_repositioned','sticker_removed')) as used_playground
      from events group by visitor_id
    ),
    visitor_totals as (
      select count(*) as visitors,
        count(*) filter (where sessions > 1) as returning,
        coalesce(sum(sessions), 0) as sessions,
        count(*) filter (where browser_observed) as conversion_visitors,
        count(*) filter (where completed and browser_observed) as converted,
        count(*) filter (where saw_list) as exposed,
        count(*) filter (where reveals > 0) as revealed,
        count(*) filter (where saw_list and reveals > 0) as exposed_and_revealed,
        count(*) filter (where reveals > 0 and completed) as revealed_converted,
        count(*) filter (where saw_list and reveals = 0 and completed) as unrevealed_converted,
        coalesce(sum(greatest(reveals - 1, 0)), 0) as repeated_reveals,
        count(*) filter (where saw_playground) as playground_visitors,
        count(*) filter (where used_playground) as playground_interactors,
        count(*) filter (where saw_playground and used_playground) as playground_participants
      from visitors
    ),
    completions_by_order as (
      select count(*) filter (where e.occurred_at < v.first_reveal) as before,
        count(*) filter (where e.occurred_at > v.first_reveal) as after,
        count(*) filter (where e.occurred_at = v.first_reveal) as tied
      from events e join visitors v using (visitor_id)
      where e.name = 'rsvp_completed' and v.first_reveal is not null
    ),
    paired_reveals as (
      select distinct on (e.visitor_id) extract(epoch from e.occurred_at - v.occurred_at) as seconds
      from events e join events v using (visitor_id, session_id)
      where e.name = 'confirmation_list_revealed' and v.name = 'confirmation_list_viewed'
        and e.occurred_at > v.occurred_at
      order by e.visitor_id, e.occurred_at, v.occurred_at desc
    ),
    exposure as (
      select section, visitor_id, session_id, min(occurred_at) as first_seen
      from events where name = 'section_viewed' group by section, visitor_id, session_id
    ),
    clicks as (
      select e.section, e.visitor_id, e.session_id, e.occurred_at, x.first_seen
      from events e left join exposure x using (section, visitor_id, session_id)
      where e.name = 'navigation_clicked'
    ),
    eligible_clicks as (
      select section, first_seen,
        rank() over (partition by section, visitor_id, session_id order by occurred_at desc) as latest,
        count(*) over (partition by section, visitor_id, session_id, occurred_at) as simultaneous
      from clicks where first_seen is null or occurred_at < first_seen
    ),
    attributed as (
      select section, count(*) as eligible,
        count(*) filter (where first_seen is not null and latest = 1 and simultaneous = 1) as reached
      from eligible_clicks group by section
    ),
    engagement as (
      select e.section, count(distinct (e.visitor_id, e.session_id)) as engaged,
        count(distinct (e.visitor_id, e.session_id)) filter (where x.first_seen is not null) as overlap
      from events e left join exposure x using (section, visitor_id, session_id)
      where e.name in (
        'confirmation_list_revealed','rsvp_started','rsvp_submitted','rsvp_completed',
        'sticker_picker_opened','sticker_selected','sticker_placed','sticker_repositioned','sticker_removed'
      )
      group by e.section
    ),
    section_data as (
      select s.section, coalesce(x.sessions, 0) as exposed,
        coalesce(c.clicks, 0) as clicks, coalesce(c.sessions, 0) as "clickSessions",
        coalesce(a.eligible, 0) as eligible, coalesce(a.reached, 0) as reached,
        coalesce(g.engaged, 0) as engaged, coalesce(g.overlap, 0) as "exposedAndEngaged"
      from unnest(array['inicio','quando','onde','como','presenca','expectativas']) as s(section)
      left join (select section, count(*) as sessions from exposure group by section) x using (section)
      left join (
        select section, count(*) as clicks, count(distinct (visitor_id, session_id)) as sessions from clicks group by section
      ) c using (section)
      left join attributed a using (section)
      left join engagement g using (section)
    ),
    event_totals as (
      select name, count(*) as total from events group by name
    ),
    activity_spans as (
      select visitor_id, session_id,
        tstzrange(occurred_at - legacy_activity_seconds * interval '1 second', occurred_at, '[)') as period
      from events where legacy_activity_seconds is not null
      union all
      select visitor_id, session_id, tstzrange(
        occurred_at - (span->>'fromMs')::integer * interval '1 millisecond',
        occurred_at - (span->>'toMs')::integer * interval '1 millisecond', '[)'
      ) as period
      from events cross join lateral jsonb_array_elements(activity) as span
      where activity is not null
    ),
    merged_activity as (
      select visitor_id, session_id, range_agg(period) as ranges
      from activity_spans group by visitor_id, session_id
    ),
    active_total as (
      select coalesce(floor(sum(extract(epoch from upper(span) - lower(span)))), 0) as seconds
      from merged_activity cross join lateral unnest(ranges) as span
    ),
    sticker_selections as (
      select sticker, collection, count(*) as selections
      from events where name = 'sticker_selected' group by sticker, collection
    ),
    buckets as (
      select day at time zone report_zone as bucket
      from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') as day
      where p_grain = 'day'
      union all
      select hour from generate_series(starts_at, ends_at - interval '1 hour', interval '1 hour') as hour
      where p_grain = 'hour'
    ),
    timeline_events as (
      select case when p_grain = 'day' then date_trunc('day', occurred_at, report_zone)
        else date_trunc('hour', occurred_at, 'UTC') end as bucket,
        name, visitor_id, session_id
      from events where not use_published_timeline
    ),
    timeline_sessions as (
      select bucket, visitor_id, session_id,
        bool_or(name in ('sticker_selected','sticker_placed','sticker_repositioned','sticker_removed')) as used_playground
      from timeline_events group by bucket, visitor_id, session_id
    ),
    timeline_visitors as (
      select bucket, visitor_id, count(*) as sessions, bool_or(used_playground) as used_playground
      from timeline_sessions group by bucket, visitor_id
    ),
    timeline as (
      select bucket, count(*) as visitors, sum(sessions) as sessions,
        count(*) filter (where used_playground) as playground_interactors
      from timeline_visitors group by bucket
    ),
    timeline_counts as (
      select bucket, jsonb_object_agg(name, total) as counts from (
        select bucket, name, count(*) as total from timeline_events group by bucket, name
      ) grouped_counts group by bucket
    ),
    bucket_metrics as (
      select bucket, t.visitors, t.sessions, t.playground_interactors, c.counts as event_counts
      from timeline t join timeline_counts c using (bucket)
      union all
      select day::timestamp at time zone report_zone as bucket,
        visitors, sessions, playground_interactors, event_counts
      from pesca.analytics_daily where event_id = pesca.current_event_id() and use_published_timeline and day between p_from and p_to
    )
    select jsonb_build_object(
      'overview', jsonb_build_object(
        'events', (select count(*) from events), 'sessions', v.sessions, 'visitors', v.visitors,
        'returning', v.returning, 'converted', v.converted, 'conversionVisitors', v.conversion_visitors,
        'sampled', (select count(*) from merged_activity), 'seconds', a.seconds,
        'savedRsvps', (select count(*) from pesca.rsvps where event_id = pesca.current_event_id() and created_at >= starts_at and created_at < ends_at)
      ),
      'guestList', jsonb_build_object(
        'exposed', v.exposed, 'revealed', v.revealed, 'exposedAndRevealed', v.exposed_and_revealed,
        'repeatedReveals', v.repeated_reveals,
        'revealedConverted', v.revealed_converted, 'unrevealedConverted', v.unrevealed_converted,
        'before', r.before, 'after', r.after, 'tied', r.tied,
        'paired', (select count(*) from paired_reveals),
        'meanSeconds', (select avg(seconds) from paired_reveals)
      ),
      'playground', jsonb_build_object(
        'visitors', v.playground_visitors, 'interactors', v.playground_interactors, 'participants', v.playground_participants,
        'stickers', (select coalesce(jsonb_agg(to_jsonb(s) order by selections desc, sticker), '[]'::jsonb)
          from (select sticker, selections from sticker_selections order by selections desc, sticker limit 8) s),
        'collections', (select coalesce(jsonb_agg(to_jsonb(c) order by selections desc, collection), '[]'::jsonb)
          from (select collection, sum(selections) as selections from sticker_selections group by collection) c)
      ),
      'sections', (select jsonb_agg(to_jsonb(s) order by section) from section_data s),
      'eventCounts', (select coalesce(jsonb_object_agg(name, total), '{}'::jsonb) from event_totals),
      'buckets', (select jsonb_agg(jsonb_build_object(
        'instant', to_char(bucket at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'visitors', coalesce(b.visitors, 0), 'sessions', coalesce(b.sessions, 0),
        'playgroundInteractors', coalesce(b.playground_interactors, 0),
        'eventCounts', coalesce(b.event_counts, '{}'::jsonb)
      ) order by bucket) from buckets left join bucket_metrics b using (bucket))
    )
    from visitor_totals v cross join completions_by_order r cross join active_total a
  );
  return result;
end;
$$;

revoke all on function pesca.analytics_daily_rollup(date[]) from public, pesca_runtime;
