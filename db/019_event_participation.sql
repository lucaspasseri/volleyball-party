-- A constant, non-null default backfills the existing single-event rows without
-- rewriting their original guest IDs, UUIDs or timestamps.
alter table pesca.sticker_placements drop constraint placement_photo_owner,
  drop constraint sticker_placements_guest_id_fkey, drop constraint sticker_placements_guest_id_scene_id_key;
alter table pesca.character_photos drop constraint character_photos_guest_id_fkey,
  drop constraint character_photos_guest_id_key, drop constraint character_photos_guest_id_id_key;
alter table pesca.rsvps drop constraint rsvps_guest_id_fkey, drop constraint rsvps_guest_id_key;
alter table pesca.guest_profiles drop constraint guest_profiles_pkey;

alter table pesca.guest_profiles
  add column event_id uuid not null default '8a000000-0000-4000-8000-000000000001' references pesca.events(id),
  add primary key (event_id, id);
alter table pesca.rsvps
  add column event_id uuid not null default '8a000000-0000-4000-8000-000000000001',
  add unique (event_id, guest_id),
  add foreign key (event_id, guest_id) references pesca.guest_profiles(event_id, id) on delete cascade;
alter table pesca.character_photos
  add column event_id uuid not null default '8a000000-0000-4000-8000-000000000001',
  add unique (event_id, guest_id), add unique (event_id, guest_id, id),
  add foreign key (event_id, guest_id) references pesca.rsvps(event_id, guest_id) on delete cascade;
alter table pesca.sticker_placements
  add column event_id uuid not null default '8a000000-0000-4000-8000-000000000001',
  add unique (event_id, guest_id, scene_id),
  add foreign key (event_id, guest_id) references pesca.rsvps(event_id, guest_id) on delete cascade,
  add constraint placement_photo_owner foreign key (event_id, guest_id, photo_id)
    references pesca.character_photos(event_id, guest_id, id) on delete cascade;

-- Owner fixtures and imports may omit the event to target the active scope.
-- Browser writes use the same explicit transaction scope and lock the pointer.
alter table pesca.guest_profiles alter column event_id set default pesca.current_event_id();
alter table pesca.rsvps alter column event_id set default pesca.current_event_id();
alter table pesca.character_photos alter column event_id set default pesca.current_event_id();
alter table pesca.sticker_placements alter column event_id set default pesca.current_event_id();
drop index pesca.rsvps_public_going;
create index rsvps_public_going on pesca.rsvps(event_id, created_at) where attendance_status = 'going' and not hidden;

create function pesca.event_settings(p_actor text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when pesca.is_organizer(p_actor) then jsonb_build_object(
    'event', pesca.active_event_configuration(),
    'hasRsvps', exists (select 1 from pesca.rsvps where event_id = (select event_id from pesca.active_event))
  ) end;
$$;

create function pesca.update_event_settings(p_actor text, p_id uuid, p_revision integer, p_input jsonb, p_acknowledged boolean)
returns jsonb language plpgsql security definer set search_path = '' set timezone = 'UTC' as $$
declare
  active_id uuid;
  previous pesca.events;
  input pesca.events;
  saved pesca.events;
begin
  if not pesca.is_organizer(p_actor) then return jsonb_build_object('status', 'forbidden'); end if;
  select event_id into active_id from pesca.active_event for update;
  if active_id is null or active_id is distinct from p_id then return jsonb_build_object('status', 'conflict'); end if;
  select * into previous from pesca.events where id = p_id and revision = p_revision for update;
  if not found then return jsonb_build_object('status', 'conflict'); end if;
  input := jsonb_populate_record(null::pesca.events, p_input);
  if p_acknowledged is not true and (
    (previous.starts_at, previous.ends_at, previous.timezone, previous.location_name, previous.city,
      previous.meeting_point, previous.nearby_reference, previous.latitude, previous.longitude)
    is distinct from
    (input.starts_at, input.ends_at, input.timezone, input.location_name, input.city,
      input.meeting_point, input.nearby_reference, input.latitude, input.longitude)
  ) and exists (select 1 from pesca.rsvps where event_id = p_id) then
    return jsonb_build_object('status', 'acknowledge');
  end if;
  update pesca.events e set
    name = input.name, organizer_name = input.organizer_name, age = input.age,
    starts_at = input.starts_at, ends_at = input.ends_at, timezone = input.timezone,
    location_name = input.location_name, city = input.city, meeting_point = input.meeting_point,
    nearby_reference = input.nearby_reference, latitude = input.latitude, longitude = input.longitude,
    welcome_message = input.welcome_message, court_count = input.court_count, shade_message = input.shade_message,
    bring_message = input.bring_message, rsvp_enabled = input.rsvp_enabled, rsvp_deadline = input.rsvp_deadline,
    revision = e.revision + 1
  where e.id = p_id and e.revision = p_revision returning e.* into saved;
  return jsonb_build_object('status', 'saved', 'event', to_jsonb(saved));
end;
$$;

revoke all on function pesca.event_settings(text), pesca.update_event_settings(text,uuid,integer,jsonb,boolean)
  from public, pesca_runtime;
grant execute on function pesca.event_settings(text), pesca.update_event_settings(text,uuid,integer,jsonb,boolean)
  to pesca_runtime;

create or replace function pesca.guest_response(p_actor text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'rsvp', to_jsonb(r),
    'profile', jsonb_build_object('full_name', p.full_name, 'display_name', p.display_name, 'avatar_url', p.avatar_url)
  )
  from pesca.rsvps r join pesca.guest_profiles p on p.event_id = r.event_id and p.id = r.guest_id
  where r.event_id = pesca.current_event_id() and r.guest_id = p_actor;
$$;

create or replace function pesca.organizer_rows(p_actor text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when pesca.is_organizer(p_actor) then coalesce(
    (select jsonb_agg(to_jsonb(r) || jsonb_build_object('guest_profiles', jsonb_build_object('full_name', p.full_name))
      order by r.created_at, r.id)
     from pesca.rsvps r join pesca.guest_profiles p on p.event_id = r.event_id and p.id = r.guest_id where r.event_id = pesca.current_event_id()), '[]'::jsonb)
  end;
$$;

create or replace function pesca.save_rsvp(p_actor text, p_input jsonb, p_invite_code text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  caller text := nullif(p_actor, '');
  invite_hash text;
  guest_name text;
  avatar text;
  response pesca.rsvps;
begin
  if caller is null then return jsonb_build_object('ok', false, 'code', 'unauthenticated'); end if;
  if not pesca.lock_event_for_write() then return jsonb_build_object('ok', false, 'code', 'stale_event'); end if;
  if not exists (select 1 from pesca.events where id = pesca.current_event_id()
    and rsvp_enabled and (rsvp_deadline is null or clock_timestamp() < rsvp_deadline))
    and not exists (select 1 from pesca.rsvps where event_id = pesca.current_event_id() and guest_id = caller)
  then
    return jsonb_build_object('ok', false, 'code', 'closed');
  end if;
  -- Atomic per-account limit across instances, including failed invite-code attempts.
  -- Return failures instead of raising, so the attempt counter commits.
  if not pesca.consume_rate(caller, 'rsvp', 10) then
    return jsonb_build_object('ok', false, 'code', 'rate_limited');
  end if;
  select code_hash into invite_hash from pesca.invitation_settings where id;
  if not exists(select 1 from pesca.rsvps where event_id = pesca.current_event_id() and guest_id = caller) and invite_hash is not null then
    if p_invite_code is null or char_length(p_invite_code) > 128 or extensions.crypt(btrim(p_invite_code), invite_hash) is distinct from invite_hash then
      return jsonb_build_object('ok', false, 'code', 'invite_required');
    end if;
  end if;
  if coalesce(p_input is null or jsonb_typeof(p_input) <> 'object'
    or not (p_input ?& array['full_name','attendance_status','message','contribution','companions_count','public_visibility_consent','avatar_visibility_consent'])
    or jsonb_typeof(p_input->'full_name') <> 'string'
    or char_length(btrim(p_input->>'full_name')) not between 1 and 100
    or btrim(p_input->>'full_name') !~ '[^[:space:]]'
    or jsonb_typeof(p_input->'attendance_status') <> 'string'
    or p_input->>'attendance_status' not in ('going','maybe','not_going')
    or jsonb_typeof(p_input->'message') <> 'string' or char_length(p_input->>'message') > 500
    or jsonb_typeof(p_input->'contribution') <> 'string'
    or p_input->>'contribution' not in ('','Gelo','Bebidas','Petiscos','Bola de vôlei','Cadeiras','Guarda-sol','Outro')
    or jsonb_typeof(p_input->'companions_count') <> 'number' or (p_input->>'companions_count') !~ '^[0-5]$'
    or jsonb_typeof(p_input->'public_visibility_consent') <> 'boolean'
    or jsonb_typeof(p_input->'avatar_visibility_consent') <> 'boolean', true)
  then return jsonb_build_object('ok', false, 'code', 'invalid_input'); end if;
  if (p_input->>'avatar_visibility_consent')::boolean and not (p_input->>'public_visibility_consent')::boolean then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;
  guest_name := btrim(regexp_replace(p_input->>'full_name', '[[:space:]]+', ' ', 'g'));
  avatar := p_input->>'avatar_url';
  if char_length(avatar) > 2048 or avatar !~ '^https://lh[0-9]+[.]googleusercontent[.]com/' then avatar := null; end if;
  insert into pesca.guest_profiles(id, full_name, display_name, avatar_url)
  values (caller, guest_name, left(split_part(guest_name, ' ', 1), 40), avatar)
  on conflict(event_id, id) do update set full_name = excluded.full_name, display_name = excluded.display_name,
    avatar_url = excluded.avatar_url, updated_at = now();
  insert into pesca.rsvps(guest_id, attendance_status, message, contribution, companions_count, public_visibility_consent, avatar_visibility_consent)
  values(caller, p_input->>'attendance_status', btrim(p_input->>'message'), p_input->>'contribution',
    (p_input->>'companions_count')::integer, (p_input->>'public_visibility_consent')::boolean, (p_input->>'avatar_visibility_consent')::boolean)
  on conflict(event_id, guest_id) do update set attendance_status = excluded.attendance_status, message = excluded.message,
    contribution = excluded.contribution, companions_count = excluded.companions_count,
    public_visibility_consent = excluded.public_visibility_consent, avatar_visibility_consent = excluded.avatar_visibility_consent,
    updated_at = now()
  returning * into response;
  -- hidden is organizer-controlled and survives guest edits.
  return jsonb_build_object('ok', true, 'rsvp', to_jsonb(response));
end;
$$;

create or replace function pesca.moderate_rsvp(p_actor text, p_id uuid, p_hidden boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not pesca.is_organizer(p_actor) then return jsonb_build_object('ok',false,'code','forbidden'); end if;
  if not pesca.lock_event_for_write() then return jsonb_build_object('ok',false,'code','stale_event'); end if;
  if not pesca.consume_rate(p_actor, 'moderation', 30) then return jsonb_build_object('ok',false,'code','rate_limited'); end if;
  if p_hidden is null then return jsonb_build_object('ok',false,'code','invalid_input'); end if;
  update pesca.rsvps set hidden = p_hidden, updated_at = now() where event_id = pesca.current_event_id() and id = p_id;
  return jsonb_build_object('ok', found);
end;
$$;

create or replace function pesca.public_attendance_summary() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'going', count(*) filter (where attendance_status = 'going'),
    'maybe', count(*) filter (where attendance_status = 'maybe'),
    'companions', coalesce(sum(companions_count) filter (where attendance_status = 'going'), 0)
  )
  from pesca.rsvps
  where event_id = pesca.current_event_id() and not hidden and attendance_status in ('going', 'maybe');
$$;

create or replace function pesca.public_attendance() returns jsonb
language sql stable security definer set search_path = '' as $$
  select pesca.public_attendance_summary() || jsonb_build_object(
    'guests', coalesce((select jsonb_agg(jsonb_build_object('display_name', names.display_name, 'avatar_url', names.avatar_url)) from (
      select p.display_name, case when r.avatar_visibility_consent then p.avatar_url else null end as avatar_url
      from pesca.rsvps r join pesca.guest_profiles p on p.event_id = r.event_id and p.id = r.guest_id
      where r.event_id = pesca.current_event_id() and r.attendance_status = 'going' and r.public_visibility_consent and not r.hidden
      order by r.created_at, r.id limit 200
    ) names), '[]'::jsonb)
  );
$$;

create or replace function pesca.write_beach_placement(p_actor text, p_sticker text, p_zone text, p_x numeric, p_y numeric,
  p_photo uuid, p_face jsonb, p_consent boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  previous jsonb;
  placement_id uuid;
begin
  if not pesca.lock_event_for_write() then return jsonb_build_object('ok',false,'code','stale_event'); end if;
  perform from pesca.rsvps where event_id = pesca.current_event_id() and guest_id = p_actor and attendance_status = 'going' and not hidden for update;
  if not found then return jsonb_build_object('ok',false,'code','ineligible'); end if;
  if not pesca.consume_rate(p_actor, 'sticker', 20) then return jsonb_build_object('ok',false,'code','rate_limited'); end if;
  if p_photo is not null and (p_consent is not true or p_photo is distinct from (pesca.own_character_photo(p_actor)->>'photoId')::uuid) then
    return jsonb_build_object('ok',false,'code','invalid_photo');
  end if;
  select jsonb_build_object('sticker_id', sticker_id, 'zone_id', zone_id, 'x', x, 'y', y)
    into previous from pesca.sticker_placements where event_id = pesca.current_event_id() and guest_id = p_actor and scene_id = 'copacabana';
  begin
    insert into pesca.sticker_placements(guest_id,sticker_id,zone_id,x,y,photo_id,face)
      values(p_actor,p_sticker,p_zone,p_x,p_y,p_photo,p_face)
      on conflict(event_id, guest_id, scene_id) do update set sticker_id=excluded.sticker_id, zone_id=excluded.zone_id,
        x=excluded.x, y=excluded.y, photo_id=excluded.photo_id, face=excluded.face, updated_at=now()
      returning id into placement_id;
    return jsonb_build_object('ok',true,'placement',placement_id,'previous',previous);
  exception when check_violation or not_null_violation or invalid_text_representation then
    return jsonb_build_object('ok',false,'code','invalid_input');
  end;
end;
$$;

create or replace function pesca.store_character_photo_with_placement(p_actor text, p_image bytea, p_aspect real, p_previous uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  result uuid;
  removed_placement uuid;
begin
  if not pesca.lock_event_for_write() then return null; end if;
  perform from pesca.rsvps where event_id = pesca.current_event_id() and guest_id = p_actor and attendance_status = 'going' and not hidden for update;
  if not found or (pesca.own_character_photo(p_actor)->>'photoId')::uuid is distinct from p_previous then return null; end if;
  select id into removed_placement from pesca.sticker_placements where event_id = pesca.current_event_id() and guest_id = p_actor and photo_id = p_previous;
  delete from pesca.character_photos where event_id = pesca.current_event_id() and guest_id = p_actor;
  insert into pesca.character_photos(guest_id, image, aspect) values (p_actor,p_image,p_aspect) returning id into result;
  return jsonb_build_object('photoId', result, 'removedPlacement', removed_placement);
end;
$$;

create or replace function pesca.remove_character_photo_with_placement(p_actor text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare removed_placement uuid;
begin
  if not pesca.lock_event_for_write() then return null; end if;
  perform from pesca.rsvps where event_id = pesca.current_event_id() and guest_id = p_actor for update;
  select id into removed_placement from pesca.sticker_placements where event_id = pesca.current_event_id() and guest_id = p_actor and photo_id = p_id;
  delete from pesca.character_photos where event_id = pesca.current_event_id() and guest_id = p_actor and id = p_id;
  if not found then return null; end if;
  return jsonb_build_object('removedPlacement', removed_placement);
end;
$$;

create or replace function pesca.own_character_photo(p_actor text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('photoId',id,'aspect',aspect) from pesca.character_photos where event_id = pesca.current_event_id() and guest_id = p_actor;
$$;

create or replace function pesca.begin_character_photo(p_actor text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not pesca.lock_event_for_write() then return false; end if;
  if not exists(select from pesca.rsvps where event_id = pesca.current_event_id() and guest_id = p_actor and attendance_status = 'going' and not hidden)
    then return false; end if;
  return pesca.consume_rate(p_actor, 'character_photo', 10);
end;
$$;

create or replace function pesca.read_character_photo(p_actor text, p_id uuid) returns bytea
language sql stable security definer set search_path = '' as $$
  select p.image from pesca.character_photos p where p.event_id = pesca.current_event_id() and p.id = p_id and (
    p.guest_id = p_actor or exists (
      select from pesca.sticker_placements s join pesca.rsvps r on r.event_id = s.event_id and r.guest_id = s.guest_id
      where s.photo_id = p.id and r.public_visibility_consent and r.attendance_status = 'going' and not r.hidden
    )
  );
$$;

create or replace function pesca.character_beach_scene(p_actor text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',s.id,'sticker_id',s.sticker_id,'zone_id',s.zone_id,'x',s.x,'y',s.y,
    'name',p.display_name,'mine',s.guest_id is not distinct from p_actor,'shared',r.public_visibility_consent
  ) || case when s.photo_id is null then '{}'::jsonb else
    jsonb_build_object('character',jsonb_build_object('photoId',s.photo_id,'aspect',photo.aspect,'face',s.face)) end
    order by s.created_at,s.id),'[]'::jsonb)
  from pesca.sticker_placements s join pesca.rsvps r on r.event_id=s.event_id and r.guest_id=s.guest_id
  left join pesca.character_photos photo on photo.id=s.photo_id
  join pesca.guest_profiles p on p.event_id=s.event_id and p.id=s.guest_id
  where s.event_id = pesca.current_event_id() and s.scene_id='copacabana' and r.attendance_status='going' and not r.hidden
    and (r.public_visibility_consent or s.guest_id=p_actor);
$$;
