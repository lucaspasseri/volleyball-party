-- Silver. Keep the source ID and both instants. Historical optional values stay nullable.
create view pesca.analytics_event_fact as
select id, name, visitor_id, session_id, occurred_at, ingested_at,
  (occurred_at at time zone 'America/Sao_Paulo')::date as day,
  section, schema_version, device, attendance_confirmed,
  case when name = 'session_activity' and schema_version = 1
    then (properties->>'activeSeconds')::integer end as legacy_activity_seconds,
  case when name = 'session_activity' and schema_version = 2
    then properties->'intervals' end as activity,
  properties->>'stickerId' as sticker,
  properties->>'collectionId' as collection
from pesca.analytics_events
where occurred_at >= timestamp '2000-01-01' at time zone 'America/Sao_Paulo'
  and occurred_at < timestamp '9999-12-31' at time zone 'America/Sao_Paulo';

create table pesca.analytics_pipeline_runs (
  id uuid primary key,
  version integer not null,
  mode text not null check (mode in ('full','incremental','backfill')),
  status text not null check (status in ('running','published','no_changes','failed','interrupted')),
  started_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz,
  from_day date,
  to_day date,
  metrics jsonb,
  failure text
);

create table pesca.analytics_publication (
  singleton boolean primary key check (singleton),
  run_id uuid not null references pesca.analytics_pipeline_runs(id),
  published_at timestamptz not null
);

create table pesca.analytics_dirty_days (
  day date primary key,
  marked_at timestamptz not null default clock_timestamp()
);

create table pesca.analytics_daily (
  day date primary key,
  events bigint not null check (events > 0),
  visitors bigint not null check (visitors > 0 and visitors <= events),
  sessions bigint not null check (sessions between visitors and events),
  playground_interactors bigint not null check (playground_interactors between 0 and visitors),
  event_counts jsonb not null check (jsonb_typeof(event_counts) = 'object'),
  run_id uuid not null references pesca.analytics_pipeline_runs(id)
);

-- The upsert must update an existing key. If a publisher consumes that key
-- concurrently, this either re-inserts the key or forces publication to retry.
create function pesca.analytics_mark_dirty() returns trigger
language plpgsql security definer set search_path = '' as $$
declare source_sql text;
begin
  source_sql := case tg_op
    when 'INSERT' then 'select occurred_at from new_events'
    when 'DELETE' then 'select occurred_at from old_events'
    when 'UPDATE' then 'select occurred_at from old_events union all select occurred_at from new_events'
    when 'TRUNCATE' then 'select occurred_at from pesca.analytics_events'
  end;
  execute 'insert into pesca.analytics_dirty_days as dirty(day)
    select distinct (occurred_at at time zone ''America/Sao_Paulo'')::date
    from (' || source_sql || ') source
    where occurred_at >= timestamp ''2000-01-01'' at time zone ''America/Sao_Paulo''
      and occurred_at < timestamp ''9999-12-31'' at time zone ''America/Sao_Paulo'' order by 1
    on conflict (day) do update set marked_at = dirty.marked_at';
  return null;
end;
$$;

create trigger analytics_dirty_insert after insert on pesca.analytics_events
referencing new table as new_events for each statement execute function pesca.analytics_mark_dirty();
create trigger analytics_dirty_delete after delete on pesca.analytics_events
referencing old table as old_events for each statement execute function pesca.analytics_mark_dirty();
create trigger analytics_dirty_update after update on pesca.analytics_events
referencing old table as old_events new table as new_events for each statement execute function pesca.analytics_mark_dirty();
create trigger analytics_dirty_truncate before truncate on pesca.analytics_events
for each statement execute function pesca.analytics_mark_dirty();

-- Each supplied date maps to an indexed occurrence range. NULL selects all retained days.
create function pesca.analytics_daily_rollup(p_days date[] default null)
returns table (day date, events bigint, visitors bigint, sessions bigint, playground_interactors bigint, event_counts jsonb)
language sql stable set search_path = '' as $$
  with source as materialized (
    select e.day, e.name, e.visitor_id, e.session_id from pesca.analytics_event_fact e where p_days is null
    union all
    select d.day, e.name, e.visitor_id, e.session_id
    from unnest(p_days) d(day) join pesca.analytics_event_fact e
      on e.occurred_at >= d.day::timestamp at time zone 'America/Sao_Paulo'
      and e.occurred_at < (d.day + 1)::timestamp at time zone 'America/Sao_Paulo'
  ),
  session_groups as (
    select day, visitor_id, session_id, bool_or(name in
      ('sticker_selected','sticker_placed','sticker_repositioned','sticker_removed')) as interacted
    from source group by day, visitor_id, session_id
  ),
  visitor_groups as (
    select day, visitor_id, count(*) as sessions, bool_or(interacted) as interacted
    from session_groups group by day, visitor_id
  ),
  totals as (
    select day, count(*) as visitors, sum(sessions)::bigint as sessions,
      count(*) filter (where interacted) as playground_interactors
    from visitor_groups group by day
  ),
  counts as (
    select day, sum(n)::bigint as events, jsonb_object_agg(name, n) as event_counts
    from (select day, name, count(*) as n from source group by day, name) grouped
    group by day
  )
  select counts.day, counts.events, totals.visitors, totals.sessions, totals.playground_interactors, counts.event_counts
  from counts join totals using (day);
$$;

-- Independent Bronze comparison, including absent target dates and unexpected target rows.
create function pesca.analytics_daily_differences(p_days date[] default null)
returns setof date language sql stable set search_path = '' as $$
  with raw as materialized (
    select (occurred_at at time zone 'America/Sao_Paulo')::date as day, name, visitor_id, session_id
    from pesca.analytics_events where p_days is null
      and occurred_at >= timestamp '2000-01-01' at time zone 'America/Sao_Paulo'
      and occurred_at < timestamp '9999-12-31' at time zone 'America/Sao_Paulo'
    union all
    select d.day, name, visitor_id, session_id
    from unnest(p_days) d(day) join pesca.analytics_events e
      on e.occurred_at >= d.day::timestamp at time zone 'America/Sao_Paulo'
      and e.occurred_at < (d.day + 1)::timestamp at time zone 'America/Sao_Paulo'
  ),
  expected_counts as (
    select day, jsonb_object_agg(name, n) as counts
    from (select day, name, count(*) as n from raw group by day, name) names
    group by day
  ),
  expected as (
    select day, count(*) as events, count(distinct visitor_id) as visitors,
      count(distinct (visitor_id, session_id)) as sessions,
      count(distinct visitor_id) filter (where name in
        ('sticker_selected','sticker_placed','sticker_repositioned','sticker_removed')) as playground_interactors
    from raw group by day
  ),
  target as (select * from pesca.analytics_daily where p_days is null or day = any(p_days))
  select coalesce(expected.day, target.day)
  from (expected join expected_counts using (day)) full join target using (day)
  where (expected.events, expected.visitors, expected.sessions, expected.playground_interactors, expected_counts.counts)
    is distinct from (target.events, target.visitors, target.sessions, target.playground_interactors, target.event_counts);
$$;

-- Operators grant these three functions to a dedicated scheduled login.
-- The scheduler can submit incremental runs but cannot inspect raw events or edit run history.
create function pesca.analytics_pipeline_start(p_run uuid, p_mode text, p_from date, p_to date) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_mode is null or p_mode not in ('incremental','full','backfill')
    or (p_mode <> 'backfill' and (p_from is not null or p_to is not null))
    or (p_mode = 'backfill' and (p_from is null or p_to is null
      or p_from < date '2000-01-01' or p_to > date '9999-12-30' or p_to - p_from not between 0 and 365))
  then
    raise invalid_parameter_value;
  end if;
  if p_mode <> 'incremental' and session_user <> current_user then
    raise insufficient_privilege;
  end if;
  if not pg_try_advisory_xact_lock(hashtext('pesca.analytics_pipeline')) then
    raise lock_not_available;
  end if;
  update pesca.analytics_pipeline_runs set status = 'interrupted',
    finished_at = clock_timestamp(), failure = 'interrupted' where status = 'running';
  insert into pesca.analytics_pipeline_runs(id, version, mode, status, from_day, to_day)
    values (p_run, 1, p_mode, 'running', p_from, p_to);
end;
$$;

create function pesca.analytics_pipeline_fail(p_run uuid, p_failure text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not pg_try_advisory_xact_lock(hashtext('pesca.analytics_pipeline')) then
    raise lock_not_available;
  end if;
  if p_failure is null or p_failure not in ('initialization_required','data_quality','concurrency','timeout',
    'configuration','database_unavailable','publication','transformation') then
    raise invalid_parameter_value;
  end if;
  update pesca.analytics_pipeline_runs set status = 'failed', finished_at = clock_timestamp(), failure = p_failure
  where id = p_run and status = 'running' and (mode = 'incremental' or session_user = current_user);
end;
$$;

create function pesca.analytics_publish(p_run uuid, p_batch integer) returns jsonb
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
    days := array(select day from pesca.analytics_dirty_days order by day limit p_batch);
    if cardinality(days) = 0 then
      details := jsonb_build_object('inputEvents', 0, 'outputRows', 0, 'affectedDays', 0, 'reconciliation', 'unchanged');
      update pesca.analytics_pipeline_runs set status = 'no_changes', finished_at = clock_timestamp(), metrics = details
        where id = p_run;
      return details || jsonb_build_object('status','no_changes');
    end if;
  end if;

  delete from pesca.analytics_daily where days is null or day = any(days);
  insert into pesca.analytics_daily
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

create function pesca.analytics_daily_covered(p_from date, p_to date) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from pesca.analytics_publication)
    and not exists (select 1 from pesca.analytics_dirty_days where day between p_from and p_to);
$$;

-- A consistent source observation for live reports and a publication checkpoint for daily data.
create function pesca.analytics_data_state(p_actor text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when pesca.is_organizer(p_actor) then jsonb_build_object(
    'observedAt', statement_timestamp(),
    'latestReceipt', (select ingested_at from pesca.analytics_events
      where isfinite(ingested_at) order by ingested_at desc limit 1),
    'checkpoint', (select run_id from pesca.analytics_publication),
    'publishedAt', (select published_at from pesca.analytics_publication)
  ) end;
$$;

create function pesca.analytics_data_studio(p_actor text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when pesca.is_organizer(p_actor) then pesca.analytics_data_state(p_actor) || jsonb_build_object(
    'pendingDays', (select count(*) from pesca.analytics_dirty_days),
    'oldestPendingAt', (select min(marked_at) from pesca.analytics_dirty_days),
    'publishedRows', (select count(*) from pesca.analytics_daily),
    'runs', (select coalesce(jsonb_agg(to_jsonb(j) order by started_at desc, id), '[]'::jsonb)
      from (select id, version, mode,
        case when status = 'running' and started_at < statement_timestamp() - interval '10 minutes'
          then 'interrupted' else status end as status,
        started_at, finished_at, from_day, to_day, metrics, failure,
        extract(epoch from finished_at - started_at) * 1000 as duration_ms
        from pesca.analytics_pipeline_runs order by started_at desc, id limit 25) j)
  ) end;
$$;

create function pesca.analytics_daily_export(p_actor text, p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when pesca.is_organizer(p_actor)
    and p_from between date '2000-01-01' and date '9999-12-30'
    and p_to between p_from and date '9999-12-30' and p_to - p_from <= 365
  then pesca.analytics_data_state(p_actor) || case
    when not pesca.analytics_daily_covered(p_from, p_to) then jsonb_build_object('status', 'pending')
    else jsonb_build_object('status', 'ready', 'rows', coalesce((
      select jsonb_agg(jsonb_build_object('date', day, 'events', events, 'visitors', visitors, 'sessions', sessions,
        'playgroundInteractors', playground_interactors, 'eventCounts', event_counts) order by day)
      from pesca.analytics_daily where day between p_from and p_to
    ), '[]'::jsonb)) end
  end;
$$;

revoke all on pesca.analytics_event_fact, pesca.analytics_pipeline_runs, pesca.analytics_publication,
  pesca.analytics_dirty_days, pesca.analytics_daily from public, pesca_runtime;
revoke all on function pesca.analytics_mark_dirty(), pesca.analytics_daily_rollup(date[]),
  pesca.analytics_daily_differences(date[]), pesca.analytics_publish(uuid,integer),
  pesca.analytics_pipeline_start(uuid,text,date,date), pesca.analytics_pipeline_fail(uuid,text),
  pesca.analytics_daily_covered(date,date), pesca.analytics_data_state(text),
  pesca.analytics_data_studio(text), pesca.analytics_daily_export(text,date,date) from public, pesca_runtime;
grant execute on function pesca.analytics_data_state(text),
  pesca.analytics_data_studio(text), pesca.analytics_daily_export(text,date,date) to pesca_runtime;
