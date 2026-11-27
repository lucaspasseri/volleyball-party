-- Keep the original projection callable during rolling deployment and rollback.
-- New writers must use finite timestamps. Existing rows stay available to audit.
alter table pesca.analytics_events add constraint analytics_finite_timestamps
  check (isfinite(occurred_at) and isfinite(ingested_at)) not valid;

create function pesca.analytics_behavioral_source_v2(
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
    where occurred_at >= starts_at and occurred_at < cutoff_at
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

revoke all on function pesca.analytics_behavioral_source_v2(text,date,date,integer,text) from public, pesca_runtime;
grant execute on function pesca.analytics_behavioral_source_v2(text,date,date,integer,text) to pesca_runtime;
