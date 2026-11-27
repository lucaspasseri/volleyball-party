-- Synthetic browser events for the disposable test database, November 11–16.
-- UUID namespaces 91000000–94000000 are reserved for this fixture.
with participants as (
  select n, n % 12 as slot, n / 12 as day,
    case when n % 12 < 4 then 'paredao' when n % 12 < 6 then 'hinata'
      when n % 12 < 9 then 'coco' when n % 12 < 11 then 'goku' else 'personalized' end as sticker
  from generate_series(0, 71) n
),
locations as (
  select *, round((slot % 3 - 1) * .004, 3) as jitter,
    case when day = 1 and slot in (1,7) then 2
      when day = 4 and slot in (2,8) then 3 else day end as report_day,
    case when slot < 4 then .20 when slot < 6 then .48 when slot < 9 then .89 else .82 end as x,
    case when slot < 4 then .54 when slot < 6 then .52 when slot < 9 then .47 else .395 end as y
  from participants
),
properties as (
  select *, jsonb_build_object('scene','copacabana-v1','stickerId',sticker,
      'collectionId',pesca.analytics_sticker_collection(sticker)) as catalog,
    jsonb_build_object('placementId', '94000000-0000-8000-8000-' || lpad(n::text, 12, '0')) as placement
  from locations
)
insert into pesca.analytics_events (id, name, visitor_id, session_id, occurred_at, page_path, section, properties, schema_version)
select ('91000000-0000-4000-8000-' || lpad((n * 10 + offset_minute)::text, 12, '0'))::uuid, event.name,
  ('92000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
  ('93000000-0000-4000-8000-' || lpad((case when offset_minute = 7 then n + 72 else n end)::text, 12, '0'))::uuid,
  timestamptz '2026-11-11 03:00:00+00' + report_day * interval '24 hours' + slot * interval '13 minutes' + offset_minute * interval '1 minute'
    + case when offset_minute = 7 then interval '4 hours' else interval '0' end,
  '/', 'expectativas', catalog || event.props, 1
from properties
cross join lateral (values
  ('sticker_selected', 0, '{}'::jsonb, true),
  ('sticker_placed', 1, placement || jsonb_build_object('x',x+jitter,'y',y), true),
  ('sticker_repositioned', 2, placement || jsonb_build_object('previousX', x+jitter, 'previousY', y,
    'x', (case when slot < 3 then .89 when slot between 6 and 8 then .82 else .20 end) + jitter + case when slot = 3 then .008 else 0 end,
    'y', case when slot < 3 then .47 when slot between 6 and 8 then .395 else .54 end), slot not in (4,5)),
  ('sticker_removed', 4, placement, slot = 11),
  ('sticker_selected', 7, '{}'::jsonb, slot = 0)
) event(name, offset_minute, props, include)
where event.include
on conflict (id) do nothing;
