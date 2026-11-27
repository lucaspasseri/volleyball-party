-- Companion fixture to analytics-spatial.sql. Browser and session UUIDs match
-- the spatial rows. This file is loaded only by the disposable test harness.
with participants as (
  select n, n % 12 as slot, n / 12 as day from generate_series(0, 71) n
),
cohorts as (
  select n, slot, 'beach' as cohort,
    timestamptz '2026-11-11 03:00:00+00'
      + (case when day = 1 and slot in (1,7) then 2 when day = 4 and slot in (2,8) then 3 else day end) * interval '1 day'
      + slot * interval '13 minutes' - interval '3 minutes' as started
  from participants
  union all
  select n + 100, slot, 'quiet', timestamptz '2026-11-11 14:00:00+00' + day * interval '1 day' + slot * interval '9 minutes'
  from participants where slot < 6
  union all
  select n + 72, slot, 'returning', timestamptz '2026-11-11 07:03:00+00' + day * interval '1 day'
  from participants where slot = 0
),
sequence as (
  select c.*, event.*
  from cohorts c
  cross join lateral (values
    (0, 'page_viewed', null, '{}'::jsonb, 1, null::boolean, true),
    (3, 'section_viewed', 'inicio', '{}'::jsonb, 1, null, true),
    (8, 'section_viewed', 'quando', '{}'::jsonb, 1, null, true),
    (12, 'session_activity', null, '{"activeSeconds":12,"intervals":[{"fromMs":12000,"toMs":9000},{"fromMs":9000,"toMs":4000,"section":"inicio"},{"fromMs":4000,"toMs":0,"section":"quando"}]}'::jsonb, 2, null, true),
    (16, 'section_viewed', 'onde', '{}'::jsonb, 1, null, c.slot between 4 and 5 or c.slot between 9 and 10),
    (19, 'map_clicked', 'onde', '{}'::jsonb, 1, null, c.slot between 4 and 5 or c.slot between 9 and 10),
    (20, 'calendar_clicked', 'quando', '{}'::jsonb, 1, null, c.slot = 11),
    (23, 'section_viewed', 'como', '{}'::jsonb, 1, null, c.slot between 9 and 10),
    (26, 'rsvp_section_viewed', 'presenca', '{}'::jsonb, 1, null, c.cohort <> 'returning' and c.slot < 9),
    (27, 'session_activity', null, '{"activeSeconds":1,"intervals":[{"fromMs":1000,"toMs":0,"section":"presenca"}]}'::jsonb, 2, null, c.cohort <> 'returning' and c.slot < 9),
    (31, 'confirmation_list_viewed', 'presenca', '{}'::jsonb, 1, null, c.slot between 4 and 8 or c.cohort = 'quiet'),
    (36, 'confirmation_list_revealed', 'presenca', '{"confirmedGuests":14}'::jsonb, 1, null, c.slot between 4 and 7),
    (39, 'confirmation_list_hidden', 'presenca', '{}'::jsonb, 1, null, c.slot between 4 and 5),
    (40, 'rsvp_started', 'presenca', '{}'::jsonb, 1, null, c.cohort = 'beach' and (c.slot < 4 or c.slot between 6 and 8)),
    (58, 'rsvp_submitted', 'presenca', '{}'::jsonb, 1, null, c.cohort = 'beach' and c.slot < 4),
    (61, 'rsvp_completed', 'presenca', '{}'::jsonb, 1, c.slot < 3, c.cohort = 'beach' and c.slot < 4),
    (62, 'section_revisited', 'quando', '{}'::jsonb, 1, null, c.cohort = 'quiet' or c.slot between 9 and 10),
    (67, 'session_activity', null, '{"activeSeconds":5,"intervals":[{"fromMs":5000,"toMs":0,"section":"quando"}]}'::jsonb, 2, null, c.cohort = 'quiet' or c.slot between 9 and 10),
    (75, 'section_viewed', 'expectativas', '{}'::jsonb, 1, null, c.cohort <> 'quiet'),
    (80, 'playground_viewed', 'expectativas', '{"scene":"copacabana-v1"}'::jsonb, 1, null, c.cohort <> 'quiet'),
    (86, 'sticker_picker_opened', 'expectativas', '{"scene":"copacabana-v1"}'::jsonb, 1, null, c.cohort <> 'quiet'),
    (101, 'session_activity', null, '{"activeSeconds":15,"intervals":[{"fromMs":15000,"toMs":0,"section":"expectativas"}]}'::jsonb, 2, null, c.cohort <> 'quiet')
  ) event(seconds,name,section,props,version,attendance,include)
  where event.include
)
insert into pesca.analytics_events
  (id, name, visitor_id, session_id, occurred_at, ingested_at, page_path, section, properties, schema_version, device, attendance_confirmed)
select (case when name = 'rsvp_completed' then '95000000-0000-8000-8000-' else '95000000-0000-4000-8000-' end
    || lpad((n * 200 + seconds)::text, 12, '0'))::uuid,
  name,
  ('92000000-0000-4000-8000-' || lpad((case when cohort = 'returning' then n - 72 else n end)::text, 12, '0'))::uuid,
  ('93000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
  started + seconds * interval '1 second', started + (seconds + 2) * interval '1 second',
  '/', section, props, version,
  case when name <> 'rsvp_completed' then case
    when slot = 11 then 'tablet' when slot % 2 = 0 then 'mobile' else 'desktop' end end, attendance
from sequence
on conflict (id) do nothing;
