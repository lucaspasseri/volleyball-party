begin;
truncate pesca.analytics_events, pesca.analytics_ingestion_limit, pesca.rsvps, pesca.guest_profiles cascade;
insert into pesca.organizers (user_id) values ('analytics-organizer');
\ir ../fixtures/analytics-report.sql
insert into pesca.analytics_events (id, name, visitor_id, session_id, occurred_at, page_path, properties, schema_version)
select ('80000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, 'page_viewed',
  '20000000-0000-4000-8000-000000000010', '30000000-0000-4000-8000-000000000010',
  utc::timestamptz, '/', '{}', 1
from (values
  (1, '2019-02-17T01:30:00Z'), (2, '2019-02-17T02:30:00Z'), (3, '2019-02-17T03:00:00Z'),
  (4, '2018-11-04T02:59:59Z'), (5, '2018-11-04T03:00:00Z')
) as sample(n, utc);

set local time zone 'Asia/Tokyo';
set local role pesca_runtime;

do $$
declare
  report jsonb;
  sections jsonb;
begin
  assert pesca.analytics_report('guest', '2026-11-11', '2026-11-12', 'day', null) is null;
  assert pesca.analytics_report(null, '2026-11-11', '2026-11-12', 'day', null) is null;
  assert pesca.analytics_report('analytics-organizer', '2026-11-18', '2026-11-11', 'day', null) is null;
  assert pesca.analytics_report('analytics-organizer', '2026-11-11', '2026-11-18', 'hour', null) is null;
  assert pesca.analytics_report('analytics-organizer', '2026-11-11', '2027-11-12', 'day', null) is null;
  assert pesca.analytics_report('analytics-organizer', '-infinity', 'infinity', 'day', null) is null;
  assert pesca.analytics_report('analytics-organizer', '2026-11-11', '2026-11-12', 'day', 'unknown') is null;
  assert not has_table_privilege('pesca_runtime', 'pesca.analytics_events', 'select');
  assert not has_function_privilege('pesca_untrusted', 'pesca.analytics_report(text,date,date,text,text)', 'execute');

  assert pesca.ingest_analytics_events('[
    {"id":"10000000-0000-4000-8000-000000000002","name":"page_viewed","visitorId":"20000000-0000-4000-8000-000000000001","sessionId":"30000000-0000-4000-8000-000000000001","occurredAt":"2026-11-11T03:00:00Z","pagePath":"/","version":1,"properties":{}},
    {"id":"10000000-0000-4000-8000-000000000050","name":"confirmation_list_viewed","visitorId":"20000000-0000-4000-8000-000000000001","sessionId":"30000000-0000-4000-8000-000000000001","occurredAt":"2026-11-11T03:04:30Z","pagePath":"/","section":"presenca","version":1,"properties":{}}
  ]') = 0, 'duplicate ID and session exposure constraints';

  report := pesca.analytics_report('analytics-organizer', '2026-11-11', '2026-11-12', 'day', null);
  assert report->'overview' = '{"events":45,"sessions":6,"visitors":5,"returning":1,"converted":4,"conversionVisitors":5,"sampled":2,"seconds":30,"savedRsvps":2}';
  assert report->'guestList' = '{"exposed":4,"revealed":3,"exposedAndRevealed":2,"repeatedReveals":1,"revealedConverted":3,"unrevealedConverted":1,"before":1,"after":1,"tied":1,"paired":2,"meanSeconds":60}';
  assert report->'playground' = '{"visitors":2,"interactors":2,"participants":1,"stickers":[{"sticker":"paredao","selections":2},{"sticker":"goku","selections":1}],"collections":[{"collection":"beach","selections":2},{"collection":"dragon-ball-z","selections":1}]}';
  assert report->'eventCounts' @> '{"page_viewed":4,"rsvp_completed":4,"rsvp_section_viewed":1,"rsvp_started":2,"rsvp_submitted":2,"rsvp_failed":1,"sticker_placed":1,"sticker_repositioned":1,"sticker_removed":1}';
  assert report->'sections' @> '[
    {"section":"presenca","exposed":2,"clicks":4,"clickSessions":2,"eligible":2,"reached":1,"engaged":5,"exposedAndEngaged":2},
    {"section":"expectativas","exposed":1,"engaged":2,"exposedAndEngaged":1},
    {"section":"onde","exposed":1,"clicks":2,"clickSessions":1,"eligible":2,"reached":0},
    {"section":"como","exposed":0,"clicks":1,"clickSessions":1,"eligible":1,"reached":0}
  ]';
  assert report#>'{buckets,0}' @> '{"instant":"2026-11-11T03:00:00Z","visitors":3,"sessions":3,"eventCounts":{"page_viewed":3,"rsvp_completed":2,"confirmation_list_revealed":3}}';
  assert report#>'{buckets,1}' @> '{"instant":"2026-11-12T03:00:00Z","visitors":3,"sessions":3,"playgroundInteractors":2,"eventCounts":{"page_viewed":1,"rsvp_completed":2,"confirmation_list_revealed":1}}';
  assert report::text not like '%Synthetic%' and report::text not like '%20000000-0000%';
  assert report::text not like '%placementId%' and report::text not like '%activeSeconds%';

  report := pesca.analytics_report('analytics-organizer', '2026-11-11', '2026-11-12', 'hour', 'presenca');
  assert report->'overview' @> '{"sessions":2,"visitors":2,"converted":1,"savedRsvps":2}';
  assert report->'eventCounts' @> '{"page_viewed":2,"section_viewed":3,"rsvp_completed":1}';
  assert jsonb_array_length(report->'buckets') = 48;
  assert report#>'{buckets,0,eventCounts}' @> '{"page_viewed":1,"confirmation_list_revealed":2}';
  assert report#>'{buckets,1}' @> '{"instant":"2026-11-11T04:00:00Z","sessions":0,"visitors":0,"eventCounts":{}}';
  assert report#>'{buckets,2,eventCounts}' @> '{"page_viewed":1,"rsvp_failed":1}';

  report := pesca.analytics_report('analytics-organizer', '2026-11-12', '2026-11-12', 'day', 'como');
  assert report->'overview' = '{"events":0,"sessions":0,"visitors":0,"returning":0,"converted":0,"conversionVisitors":0,"sampled":0,"seconds":0,"savedRsvps":1}';
  assert report#>'{guestList,meanSeconds}' = 'null'::jsonb;
  assert report->'eventCounts' = '{}'::jsonb and report#>'{playground,stickers}' = '[]'::jsonb;
  assert report->'buckets' = '[{"instant":"2026-11-12T03:00:00Z","eventCounts":{},"playgroundInteractors":0,"sessions":0,"visitors":0}]';

  report := pesca.analytics_report('analytics-organizer', '2019-02-16', '2019-02-16', 'hour', null);
  assert jsonb_array_length(report->'buckets') = 25;
  assert report#>>'{buckets,23,instant}' = '2019-02-17T01:00:00Z';
  assert report#>>'{buckets,24,instant}' = '2019-02-17T02:00:00Z';
  assert report#>'{buckets,23,eventCounts}' = '{"page_viewed":1}';
  assert report#>'{buckets,24,eventCounts}' = '{"page_viewed":1}';
  assert report->'eventCounts' = '{"page_viewed":2}';
  report := pesca.analytics_report('analytics-organizer', '2018-11-04', '2018-11-04', 'hour', null);
  assert jsonb_array_length(report->'buckets') = 23;
  assert report#>'{buckets,0,eventCounts}' = '{"page_viewed":1}';
  report := pesca.analytics_report('analytics-organizer', '2018-11-04', '2018-11-04', 'day', null);
  assert report#>'{buckets,0,eventCounts}' = '{"page_viewed":1}';
end $$;

reset role;
-- A conversion alone is diagnostic coverage, and overlapping v1/v2 activity
-- from one session counts once. An unsupported timestamp tie cannot make a pair.
insert into pesca.analytics_events (id, name, visitor_id, session_id, occurred_at, page_path, section, properties, schema_version) values
  ('81000000-0000-8000-8000-000000000001','rsvp_completed','20000000-0000-4000-8000-000000000011','30000000-0000-4000-8000-000000000011','2026-11-14T03:01:00Z','/','presenca','{}',1),
  ('81000000-0000-4000-8000-000000000002','session_activity','20000000-0000-4000-8000-000000000012','30000000-0000-4000-8000-000000000012','2026-11-14T03:01:10Z','/',null,'{"activeSeconds":10}',1),
  ('81000000-0000-4000-8000-000000000003','session_activity','20000000-0000-4000-8000-000000000012','30000000-0000-4000-8000-000000000012','2026-11-14T03:01:15Z','/',null,'{"activeSeconds":10,"intervals":[{"fromMs":10000,"toMs":0}]}',2),
  ('81000000-0000-4000-8000-000000000004','confirmation_list_viewed','20000000-0000-4000-8000-000000000012','30000000-0000-4000-8000-000000000012','2026-11-14T03:01:16Z','/','presenca','{}',1),
  ('81000000-0000-4000-8000-000000000005','confirmation_list_revealed','20000000-0000-4000-8000-000000000012','30000000-0000-4000-8000-000000000012','2026-11-14T03:01:16Z','/','presenca','{"confirmedGuests":1}',1);
do $$
declare report jsonb := pesca.analytics_report('analytics-organizer', '2026-11-14', '2026-11-14', 'day', null);
begin
  assert report->'overview' @> '{"visitors":2,"sessions":2,"converted":0,"conversionVisitors":1,"sampled":1,"seconds":15}';
  assert report->'eventCounts' @> '{"rsvp_completed":1}';
  assert report->'guestList' @> '{"paired":0,"meanSeconds":null}';
end $$;

-- Representative volume with multiple events per session. This is a local regression budget.
with volume as (
  select n, case when n <= 8000 then 'section_viewed'
    when n <= 16000 then 'navigation_clicked'
    when n <= 24000 then 'confirmation_list_viewed'
    when n <= 32000 then 'confirmation_list_revealed'
    else 'page_viewed' end as name
  from generate_series(1, 40000) as n
)
insert into pesca.analytics_events (id, name, visitor_id, session_id, occurred_at, page_path, section, properties, schema_version)
select ('50000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, name,
  ('60000000-0000-4000-8000-' || lpad((n % 2000)::text, 12, '0'))::uuid,
  ('70000000-0000-4000-8000-' || lpad((n % 8000)::text, 12, '0'))::uuid,
  '2026-07-01 03:00:00Z'::timestamptz + interval '1 minute' * n, '/',
  case when name <> 'page_viewed' then 'presenca' end,
  (case name when 'navigation_clicked' then '{"source":"cta"}'
    when 'confirmation_list_revealed' then '{"confirmedGuests":1}' else '{}' end)::jsonb, 1
from volume;
analyze pesca.analytics_events;
set local role pesca_runtime;
set local statement_timeout = '5s';
do $$
declare report jsonb;
begin
  report := pesca.analytics_report('analytics-organizer', '2026-07-01', '2026-07-31', 'day', null);
  assert report->'overview' @> '{"events":40000,"sessions":8000,"visitors":2000,"returning":2000}';
  assert report->'guestList' @> '{"paired":2000,"meanSeconds":480000}';
  assert jsonb_array_length(report->'buckets') = 31;
  assert octet_length(report::text) < 12000, 'client payload bounded by intervals and dimensions';
end $$;
-- Exercise the report's cached statements beyond PostgreSQL's first five
-- custom plans. Each invocation has its own five-second statement budget.
select format($sql$
  do $test$
  declare report jsonb;
  begin
    report := pesca.analytics_report('analytics-organizer', '2026-07-01', '2026-07-31', 'day', %L);
    assert report->'overview' @> '{"events":40000,"sessions":8000,"visitors":2000,"returning":2000}';
    assert report->'guestList' @> '{"paired":2000,"meanSeconds":480000}';
  end $test$;
$sql$, case when n = 7 then 'presenca' else null end)
from generate_series(1, 7) as n
\gexec
rollback;
