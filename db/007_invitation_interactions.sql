-- Keep the initial invitation aggregate-only. The original public function
-- remains the on-demand path and applies the existing per-guest consent filter.
create function pesca.public_attendance_summary() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'going', count(*) filter (where attendance_status = 'going'),
    'maybe', count(*) filter (where attendance_status = 'maybe'),
    'companions', coalesce(sum(companions_count) filter (where attendance_status = 'going'), 0)
  )
  from pesca.rsvps
  where not hidden and attendance_status in ('going', 'maybe');
$$;

create or replace function pesca.public_attendance() returns jsonb
language sql stable security definer set search_path = '' as $$
  select pesca.public_attendance_summary() || jsonb_build_object(
    'guests', coalesce((select jsonb_agg(jsonb_build_object('display_name', names.display_name, 'avatar_url', names.avatar_url)) from (
      select p.display_name, case when r.avatar_visibility_consent then p.avatar_url else null end as avatar_url
      from pesca.rsvps r join pesca.guest_profiles p on p.id = r.guest_id
      where r.attendance_status = 'going' and r.public_visibility_consent and not r.hidden
      order by r.created_at, r.id limit 200
    ) names), '[]'::jsonb)
  );
$$;

-- Return placement lifecycle data from under the same RSVP lock as the upsert.
create or replace function pesca.write_beach_placement(p_actor text, p_sticker text, p_zone text, p_x numeric, p_y numeric,
  p_photo uuid, p_face jsonb, p_consent boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  previous jsonb;
  placement_id uuid;
begin
  perform from pesca.rsvps where guest_id = p_actor and attendance_status = 'going' and not hidden for update;
  if not found then return jsonb_build_object('ok',false,'code','ineligible'); end if;
  if not pesca.consume_rate(p_actor, 'sticker', 20) then return jsonb_build_object('ok',false,'code','rate_limited'); end if;
  if p_photo is not null and (p_consent is not true or p_photo is distinct from (pesca.own_character_photo(p_actor)->>'photoId')::uuid) then
    return jsonb_build_object('ok',false,'code','invalid_photo');
  end if;
  select jsonb_build_object('sticker_id', sticker_id, 'zone_id', zone_id, 'x', x, 'y', y)
    into previous from pesca.sticker_placements where guest_id = p_actor and scene_id = 'copacabana';
  begin
    insert into pesca.sticker_placements(guest_id,sticker_id,zone_id,x,y,photo_id,face)
      values(p_actor,p_sticker,p_zone,p_x,p_y,p_photo,p_face)
      on conflict(guest_id,scene_id) do update set sticker_id=excluded.sticker_id, zone_id=excluded.zone_id,
        x=excluded.x, y=excluded.y, photo_id=excluded.photo_id, face=excluded.face, updated_at=now()
      returning id into placement_id;
    return jsonb_build_object('ok',true,'placement',placement_id,'previous',previous);
  exception when check_violation or not_null_violation or invalid_text_representation then
    return jsonb_build_object('ok',false,'code','invalid_input');
  end;
end;
$$;

create function pesca.store_character_photo_with_placement(p_actor text, p_image bytea, p_aspect real, p_previous uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  result uuid;
  removed_placement uuid;
begin
  perform from pesca.rsvps where guest_id = p_actor and attendance_status = 'going' and not hidden for update;
  if not found or (pesca.own_character_photo(p_actor)->>'photoId')::uuid is distinct from p_previous then return null; end if;
  select id into removed_placement from pesca.sticker_placements where guest_id = p_actor and photo_id = p_previous;
  delete from pesca.character_photos where guest_id = p_actor;
  insert into pesca.character_photos(guest_id, image, aspect) values (p_actor,p_image,p_aspect) returning id into result;
  return jsonb_build_object('photoId', result, 'removedPlacement', removed_placement);
end;
$$;

create function pesca.remove_character_photo_with_placement(p_actor text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare removed_placement uuid;
begin
  perform from pesca.rsvps where guest_id = p_actor for update;
  select id into removed_placement from pesca.sticker_placements where guest_id = p_actor and photo_id = p_id;
  delete from pesca.character_photos where guest_id = p_actor and id = p_id;
  if not found then return null; end if;
  return jsonb_build_object('removedPlacement', removed_placement);
end;
$$;

create or replace function pesca.store_character_photo(p_actor text, p_image bytea, p_aspect real, p_previous uuid) returns uuid
language sql security definer set search_path = '' as $$
  select (pesca.store_character_photo_with_placement(p_actor,p_image,p_aspect,p_previous)->>'photoId')::uuid;
$$;

create or replace function pesca.remove_character_photo(p_actor text, p_id uuid) returns boolean
language sql security definer set search_path = '' as $$
  select pesca.remove_character_photo_with_placement(p_actor,p_id) is not null;
$$;

revoke all on function pesca.public_attendance_summary(),
  pesca.store_character_photo_with_placement(text,bytea,real,uuid),
  pesca.remove_character_photo_with_placement(text,uuid) from public;
grant execute on function pesca.public_attendance_summary(),
  pesca.store_character_photo_with_placement(text,bytea,real,uuid),
  pesca.remove_character_photo_with_placement(text,uuid) to pesca_runtime;
