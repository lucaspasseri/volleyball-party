create index analytics_events_occurred on pesca.analytics_events (occurred_at);
create index rsvps_created on pesca.rsvps (created_at);

-- The caller must pass the live, server-verified Neon subject. No raw rows,
-- identity keys, coordinates or RSVP fields leave this function.
create function pesca.analytics_report(
  p_actor text, p_from date, p_to date, p_grain text, p_section text
) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  report_zone constant text := 'America/Sao_Paulo';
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
    or p_grain is null or p_grain not in ('day', 'hour')
    or (p_grain = 'hour' and p_to - p_from > 6)
    or (p_section is not null and p_section not in ('inicio','quando','onde','como','presenca','expectativas'))
  then return null; end if;
  starts_at := p_from::timestamp at time zone report_zone;
  ends_at := (p_to + 1)::timestamp at time zone report_zone;

  select into result (
    with period_events as materialized (
      select name, visitor_id, session_id, occurred_at, section,
        properties->>'activeSeconds' as active_seconds,
        properties->>'stickerId' as sticker,
        properties->>'collectionId' as collection
      from pesca.analytics_events
      where occurred_at >= starts_at and occurred_at < ends_at
    ),
    section_sessions as (
      select distinct session_id from period_events
      where name = 'section_viewed' and section = p_section
    ),
    events as materialized (
      select * from period_events e
      where p_section is null or exists (select 1 from section_sessions s where s.session_id = e.session_id)
    ),
    visitors as (
      select visitor_id, count(distinct session_id) as sessions,
        min(occurred_at) filter (where name = 'confirmation_list_revealed') as first_reveal,
        count(*) filter (where name = 'confirmation_list_revealed') as reveals,
        bool_or(name = 'confirmation_list_viewed') as saw_list,
        bool_or(name = 'rsvp_completed') as completed,
        bool_or(name = 'playground_viewed') as saw_playground,
        bool_or(name in ('sticker_selected','sticker_placed','sticker_repositioned','sticker_removed')) as used_playground
      from events group by visitor_id
    ),
    visitor_totals as (
      select count(*) as visitors,
        count(*) filter (where sessions > 1) as returning,
        count(*) filter (where completed) as converted,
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
      select section, session_id, min(occurred_at) as first_seen
      from events where name = 'section_viewed' group by section, session_id
    ),
    clicks as (
      select e.section, e.session_id, e.occurred_at, x.first_seen
      from events e left join exposure x using (section, session_id)
      where e.name = 'navigation_clicked'
    ),
    eligible_clicks as (
      select section, first_seen,
        rank() over (partition by section, session_id order by occurred_at desc) as latest,
        count(*) over (partition by section, session_id, occurred_at) as simultaneous
      from clicks where first_seen is null or occurred_at < first_seen
    ),
    attributed as (
      select section, count(*) as eligible,
        count(*) filter (where first_seen is not null and latest = 1 and simultaneous = 1) as reached
      from eligible_clicks group by section
    ),
    engagement as (
      select e.section, count(distinct e.session_id) as engaged,
        count(distinct e.session_id) filter (where x.first_seen is not null) as overlap
      from events e left join exposure x using (section, session_id)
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
        select section, count(*) as clicks, count(distinct session_id) as sessions from clicks group by section
      ) c using (section)
      left join attributed a using (section)
      left join engagement g using (section)
    ),
    event_totals as (
      select name, count(*) as total from events group by name
    ),
    totals as (
      select count(*) as events, count(distinct session_id) as sessions,
        count(distinct session_id) filter (where name = 'session_activity') as sampled,
        coalesce(sum(active_seconds::integer), 0) as seconds
      from events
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
      from events
    ),
    timeline as (
      select bucket, count(distinct visitor_id) as visitors, count(distinct session_id) as sessions,
        count(distinct visitor_id) filter (
          where name in ('sticker_selected','sticker_placed','sticker_repositioned','sticker_removed')
        ) as "playgroundInteractors"
      from timeline_events group by bucket
    ),
    timeline_counts as (
      select bucket, jsonb_object_agg(name, total) as counts from (
        select bucket, name, count(*) as total from timeline_events group by bucket, name
      ) grouped_counts group by bucket
    )
    select jsonb_build_object(
      'overview', jsonb_build_object(
        'events', t.events, 'sessions', t.sessions, 'visitors', v.visitors,
        'returning', v.returning, 'converted', v.converted, 'sampled', t.sampled, 'seconds', t.seconds,
        'savedRsvps', (select count(*) from pesca.rsvps where created_at >= starts_at and created_at < ends_at)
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
        'playgroundInteractors', coalesce(b."playgroundInteractors", 0), 'eventCounts', coalesce(c.counts, '{}'::jsonb)
      ) order by bucket) from buckets left join timeline b using (bucket) left join timeline_counts c using (bucket))
    )
    from totals t cross join visitor_totals v cross join completions_by_order r
  );
  return result;
end;
$$;

revoke all on function pesca.analytics_report(text,date,date,text,text) from public, pesca_runtime;
grant execute on function pesca.analytics_report(text,date,date,text,text) to pesca_runtime;
