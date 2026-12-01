begin;
insert into pesca.organizers (user_id) values ('spatial-organizer');
\ir ../fixtures/analytics-spatial.sql

do $$
begin
  assert pesca.analytics_spatial_zone('copacabana-v1', point(.2,.54)) = 'quadras';
  assert pesca.analytics_spatial_zone('copacabana-v1', point(.48,.51)) = 'quadras', 'second volleyball court';
  assert pesca.analytics_spatial_zone('copacabana-v1', point(.89,.47)) = 'coolers';
  assert pesca.analytics_spatial_zone('copacabana-v1', point(.82,.395)) = 'gazebo';
  assert pesca.analytics_spatial_zone('copacabana-v1', point(.89,.538)) = 'coolers', 'coolers take priority over chairs and sand';
  assert pesca.analytics_spatial_zone('copacabana-v1', point(102::float8/1536,440::float8/1024)) = 'quadras', 'inclusive vertex';
  assert pesca.analytics_spatial_zone('copacabana-v1', point(269.5::float8/1536,427::float8/1024)) = 'quadras', 'inclusive edge';
  assert pesca.analytics_spatial_zone('copacabana-v1', point(.2,.252)) = 'mar', 'ocean takes priority at the shoreline overlap';
  assert pesca.analytics_spatial_zone('copacabana-v1', point(.2,.29)) = 'orla';
  assert pesca.analytics_spatial_zone('copacabana-v1', point(.5,.7)) = 'areia';
  assert pesca.analytics_spatial_zone('copacabana-v1', point(1,1)) = 'calcadao';
  assert pesca.analytics_spatial_zone('copacabana-v1', point(.2,.05)) = 'outras';
end $$;

set local time zone 'Asia/Tokyo';
set local role pesca_runtime;
do $$
declare
  actor constant text := 'spatial-organizer';
  scene constant text := 'copacabana-v1';
  report jsonb;
  empty jsonb;
begin
  assert pesca.analytics_spatial_report('guest','2026-11-11','2026-11-16',scene,null,null,null,null) is null;
  assert pesca.analytics_spatial_report(null,'2026-11-11','2026-11-16',scene,null,null,null,null) is null;
  assert pesca.analytics_spatial_report(actor,'2026-11-11','2026-11-16','unknown',null,null,null,null) is null;
  assert pesca.analytics_spatial_report(actor,'2026-11-11','2026-11-16',scene,null,null,null,'unknown') is null;
  assert pesca.analytics_spatial_report(actor,'2026-11-11','2027-11-12',scene,null,null,null,null) is null;
  assert not has_table_privilege('pesca_runtime','pesca.analytics_spatial_zones','select');
  assert not has_table_privilege('pesca_runtime','pesca.analytics_events','select');
  assert not has_function_privilege('pesca_untrusted','pesca.analytics_spatial_report(text,date,date,text,text,text,text,text)','execute');

  report := pesca.analytics_spatial_report(actor,'2026-11-11','2026-11-16',scene,null,null,null,null);
  assert report @> '{"status":"ready","visitors":72,"sessions":78,"interactions":216,
    "totals":{"sticker_placed":72,"sticker_selected":78,"sticker_repositioned":60,"sticker_removed":6}}', report::text;
  assert report#>'{stickers,0}' = '{"key":"paredao","total":78}', (report->'stickers')::text;
  assert report#>'{collections,0}' = '{"key":"beach","total":132}';
  assert report->'zoneCounts' @> '[{"zone":"quadras","name":"sticker_placed","total":36},{"zone":"coolers","name":"sticker_repositioned","total":18}]';
  assert report->'transitions' @> '[{"origin":"coolers","destination":"gazebo","total":18},{"origin":"quadras","destination":"quadras","total":6}]';
  assert report->'activity' @> '[{"day":"2026-11-11","name":"sticker_selected","total":13}]';
  assert not report->'activity' @> '[{"name":"sticker_removed"}]', 'suppress one visitor per local day';
  assert (select sum((c->>'total')::integer) from jsonb_array_elements(report->'cells') c where c->>'layer' = 'latest') = 66;
  assert not report::text ~ '(visitorId|sessionId|placementId|92000000|93000000|94000000|previousX)';
  assert octet_length(report::text) < 20000;

  report := pesca.analytics_spatial_report(actor,'2026-11-11','2026-11-11',scene,null,'beach',null,null);
  assert report @> '{"visitors":7,"sessions":8,"interactions":22,"totals":{"sticker_selected":8,"sticker_placed":7,"sticker_repositioned":7,"sticker_removed":null}}';
  assert report->'collections' = '[{"key":"beach","total":22}]';

  report := pesca.analytics_spatial_report(actor,'2026-11-11','2026-11-11',scene,'sticker_repositioned','beach','paredao','coolers');
  assert report @> '{"visitors":3,"sessions":3,"interactions":3,
    "transitions":[{"origin":"quadras","destination":"coolers","total":3}]}';
  assert jsonb_array_length(report->'cells') = 2, 'history and latest both match';

  report := pesca.analytics_spatial_report(actor,'2026-11-11','2026-11-16',scene,'sticker_placed',null,null,'coolers');
  assert report->'cells' @> '[{"layer":"sticker_placed","total":18}]';
  assert not report->'cells' @> '[{"layer":"latest"}]', 'latest movement out of zone is not replaced by an older placement';

  empty := pesca.analytics_spatial_report(actor,'2026-11-10','2026-11-10',scene,null,null,null,null);
  report := pesca.analytics_spatial_report(actor,'2026-11-11','2026-11-11',scene,null,'personalized',null,null);
  assert empty = report, 'empty and one-visitor cohorts have indistinguishable payloads';
  assert empty @> '{"status":"limited","visitors":null,"cells":[],"stickers":[],"activity":[],"transitions":[]}';
end $$;

reset role;
-- Three visitors share one cell, a fourth is alone, and the trio later moves to the scene edge.
insert into pesca.analytics_events (id, name, visitor_id, session_id, occurred_at, page_path, section, properties, schema_version)
select ('a1000000-0000-4000-8000-' || lpad(k::text, 12, '0'))::uuid,
  name, ('a2000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
  ('a3000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, occurred_at, '/', 'expectativas',
  jsonb_build_object('scene','copacabana-v1','stickerId','personalized','collectionId','personalized',
    'placementId','a4000000-0000-8000-8000-' || lpad(n::text, 12, '0')) || position, 1
from (
  select n, n as k, 'sticker_placed' as name, timestamptz '2026-10-02 02:59:00Z' as occurred_at,
    jsonb_build_object('x', case when n = 4 then .1 else .5 + n * .001 end, 'y', .66) as position
  from generate_series(1, 4) n
  union all
  select n, n + 4, 'sticker_repositioned', timestamptz '2026-10-02 03:00:00Z',
    jsonb_build_object('x',1,'y',1,'previousX',.5 + n * .001,'previousY',.66)
  from generate_series(1, 3) n
  union all
  select 1, 8, 'sticker_removed', timestamptz '2026-10-03 03:00:00Z', '{}'::jsonb
) actions;

set local role pesca_runtime;
do $$
declare
  actor constant text := 'spatial-organizer';
  scene constant text := 'copacabana-v1';
  origin_cell constant jsonb := '[{"layer":"sticker_placed","row":10,"col":12,"total":3}]';
  edge_cell constant jsonb := '[{"layer":"sticker_repositioned","row":15,"col":23,"total":3}]';
  report jsonb;
begin
  report := pesca.analytics_spatial_report(actor,'2026-10-01','2026-10-01',scene,null,null,null,null);
  assert report @> '{"status":"ready","totals":{"sticker_placed":4,"sticker_repositioned":null}}';
  assert report->'cells' = '[{"layer":"latest","row":10,"col":12,"total":3}]'::jsonb || origin_cell;

  report := pesca.analytics_spatial_report(actor,'2026-10-01','2026-10-02',scene,null,null,null,null);
  assert report->'cells' = '[{"layer":"latest","row":15,"col":23,"total":3}]'::jsonb || origin_cell || edge_cell;

  report := pesca.analytics_spatial_report(actor,'2026-10-01','2026-10-03',scene,null,null,null,null);
  assert report->'cells' = origin_cell || edge_cell, 'removal suppresses the two-visitor latest cell and preserves history';

  report := pesca.analytics_spatial_report(actor,'2026-10-02','2026-10-03',scene,'sticker_repositioned',null,null,null);
  assert report->'cells' = edge_cell, 'São Paulo date range excludes the original placement';
end $$;

reset role;
-- Emulate a later schema that accepts v2, then reuse the same placement keys.
alter table pesca.analytics_events drop constraint analytics_event_shape;
insert into pesca.analytics_spatial_zones
select 'copacabana-v2', id, label, priority, rings, geometry, anchor
from pesca.analytics_spatial_zones where scene = 'copacabana-v1';
insert into pesca.analytics_events (id, name, visitor_id, session_id, occurred_at, page_path, section, properties, schema_version)
select replace(id::text,'91000000','95000000')::uuid, name, visitor_id, session_id, occurred_at + interval '1 minute',
  page_path, section, properties || '{"scene":"copacabana-v2","x":0,"y":0}', schema_version
from pesca.analytics_events where name = 'sticker_placed' and id::text like '91000000%';

set local role pesca_runtime;
do $$
declare report jsonb;
begin
  report := pesca.analytics_spatial_report('spatial-organizer','2026-11-11','2026-11-16','copacabana-v2',null,null,null,null);
  assert report#>>'{totals,sticker_placed}' = '72';
  assert report->'cells' = '[{"layer":"latest","row":0,"col":0,"total":72},{"layer":"sticker_placed","row":0,"col":0,"total":72}]';
  report := pesca.analytics_spatial_report('spatial-organizer','2026-11-11','2026-11-16','copacabana-v1',null,null,null,null);
  assert report#>>'{totals,sticker_placed}' = '72';
  assert not report->'cells' @> '[{"row":0,"col":0}]';
end $$;

reset role;
insert into pesca.analytics_events (id, name, visitor_id, session_id, occurred_at, page_path, section, properties, schema_version)
select ('96000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
  'sticker_repositioned', ('97000000-0000-4000-8000-' || lpad((n % 4000)::text, 12, '0'))::uuid,
  ('98000000-0000-4000-8000-' || lpad((n % 8000)::text, 12, '0'))::uuid,
  timestamptz '2026-07-01 03:00:00Z' + n * interval '1 minute', '/', 'expectativas',
  jsonb_build_object('scene','copacabana-v1','stickerId','coco','collectionId','beach',
    'placementId','99000000-0000-8000-8000-' || lpad((n % 4000)::text, 12, '0'),
    'x',.87 + (n % 80) * .0001,'y',.46,'previousX',.19 + (n % 80) * .0001,'previousY',.53), 1
from generate_series(1, 40000) n;
analyze pesca.analytics_events;
set local role pesca_runtime;
set local statement_timeout = '5s';
do $$
declare report jsonb;
begin
  report := pesca.analytics_spatial_report('spatial-organizer','2026-07-01','2026-07-31','copacabana-v1',null,null,null,null);
  assert report @> '{"interactions":40000,"visitors":4000,"sessions":8000}';
  assert report->'transitions' = '[{"origin":"quadras","destination":"coolers","total":40000}]';
  assert octet_length(report::text) < 18000;
end $$;

rollback;
