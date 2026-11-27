-- The pixel rings and representative points are authored against the uncropped
-- 1536 × 1024 painting. Store both the normalized rings and their SQL geometry.
create table pesca.analytics_spatial_zones (
  scene text not null,
  id text not null,
  label text not null,
  priority integer not null,
  rings jsonb not null,
  geometry polygon[] not null,
  anchor jsonb not null,
  primary key (scene, id),
  unique (scene, priority)
);

with zones(id, label, priority, x, y, pixels) as (values
  ('coolers', 'Coolers e bebidas', 1, 1392, 470, '[[[1180,461],[1331,431],[1505,473],[1500,558],[1240,564]]]'),
  ('gazebo', 'Gazebo', 2, 1288, 410, '[[[1109,400],[1195,349],[1474,356],[1418,431],[1108,438]]]'),
  ('quadras', 'Quadras de vôlei', 3, 435, 554, '[[[102,440],[437,414],[568,613],[13,645]],[[539,425],[835,413],[966,590],[620,615]]]'),
  ('torcida', 'Bancos', 4, 417, 857, '[[[41,852],[225,778],[455,780],[613,856],[601,949],[229,919],[37,919]]]'),
  ('cadeiras', 'Cadeiras de praia', 5, 1195, 836, '[[[1013,774],[1201,777],[1188,886],[1006,891]],[[1298,789],[1480,796],[1480,909],[1275,895]],[[1340,530],[1536,518],[1536,628],[1357,628]]]'),
  ('calcadao', 'Calçadão', 6, 497, 985, '[[[0,905],[230,925],[460,954],[720,974],[1100,995],[1536,1008],[1536,1024],[0,1024]]]'),
  ('mar', 'Mar', 7, 370, 152, '[[[0,101],[1450,101],[1430,126],[1230,159],[1010,200],[760,235],[480,253],[0,285]]]'),
  ('orla', 'Linha da água', 8, 745, 258, '[[[0,275],[480,243],[760,225],[1010,190],[1230,149],[1430,116],[1536,105],[1536,120],[1430,150],[1230,190],[1010,232],[760,276],[480,295],[0,328]]]'),
  ('areia', 'Areia livre', 9, 764, 717, '[[[0,328],[480,295],[760,276],[1010,232],[1230,190],[1430,150],[1536,120],[1536,1024],[0,1024]]]'),
  ('outras', 'Outras áreas', 10, 800, 49, '[]')
),
rings as (
  select z.id, r.ordinality as ring,
    jsonb_agg(jsonb_build_object('x', (v.value->>0)::numeric / 1536, 'y', (v.value->>1)::numeric / 1024)
      order by v.ordinality) as normalized,
    ('(' || string_agg(format('(%s,%s)', (v.value->>0)::float8 / 1536, (v.value->>1)::float8 / 1024),
      ',' order by v.ordinality) || ')')::polygon as geometry
  from zones z
  cross join lateral jsonb_array_elements(z.pixels::jsonb) with ordinality r
  cross join lateral jsonb_array_elements(r.value) with ordinality v
  group by z.id, r.ordinality
)
insert into pesca.analytics_spatial_zones
select 'copacabana-v1', z.id, z.label, z.priority,
  coalesce(jsonb_agg(r.normalized order by r.ring) filter (where r.ring is not null), '[]'::jsonb),
  coalesce(array_agg(r.geometry order by r.ring) filter (where r.ring is not null), array[]::polygon[]),
  jsonb_build_object('x', z.x::numeric / 1536, 'y', z.y::numeric / 1024)
from zones z left join rings r using (id)
group by z.id, z.label, z.priority, z.x, z.y;

-- Polygon containment includes edges. Lower priority number wins any tie.
create function pesca.analytics_spatial_zone(p_scene text, p_point point) returns text
language sql stable strict set search_path = ''
as $$
  select coalesce((
    select z.id from pesca.analytics_spatial_zones z
    where z.scene = p_scene and p_point <@ any(z.geometry)
    order by z.priority limit 1
  ), 'outras');
$$;

create index analytics_events_spatial_scene_time
  on pesca.analytics_events ((properties->>'scene'), occurred_at)
  where name in ('sticker_selected','sticker_placed','sticker_repositioned','sticker_removed');

create function pesca.analytics_spatial_report(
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
    where name in ('sticker_selected','sticker_placed','sticker_repositioned','sticker_removed')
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

revoke all on table pesca.analytics_spatial_zones from public, pesca_runtime;
revoke all on function pesca.analytics_spatial_zone(text,point) from public, pesca_runtime;
revoke all on function pesca.analytics_spatial_report(text,date,date,text,text,text,text,text) from public, pesca_runtime;
grant execute on function pesca.analytics_spatial_report(text,date,date,text,text,text,text,text) to pesca_runtime;
