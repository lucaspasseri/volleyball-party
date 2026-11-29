alter table pesca.sticker_placements
  add column speech_message text,
  add constraint sticker_placements_speech_message_check check (
    speech_message is null or (
      char_length(speech_message) between 1 and 80
      and speech_message = btrim(speech_message)
      and speech_message !~ U&'[\0001-\001F\007F-\009F\2028-\202E\2066-\2069]'
    )
  );

-- Older writers keep the stored message. The existing write still owns the
-- RSVP lock, photo validation, rate limit, and placement upsert.
create function pesca.write_beach_placement(
  p_actor text, p_sticker text, p_zone text, p_x numeric, p_y numeric,
  p_photo uuid, p_face jsonb, p_consent boolean, p_message text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  result jsonb;
  cleaned text := nullif(normalize(btrim(p_message)), '');
begin
  if char_length(cleaned) > 80 or p_message ~ U&'[\0001-\001F\007F-\009F\2028-\202E\2066-\2069]' then
    return jsonb_build_object('ok',false,'code','invalid_message');
  end if;
  result := pesca.write_beach_placement(p_actor,p_sticker,p_zone,p_x,p_y,p_photo,p_face,p_consent);
  if (result->>'ok')::boolean then
    update pesca.sticker_placements set speech_message = cleaned
    where event_id = pesca.current_event_id() and guest_id = p_actor and id = (result->>'placement')::uuid;
  end if;
  return result;
end;
$$;

create function pesca.character_beach_scene_with_messages(p_actor text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(
    scene.row || jsonb_strip_nulls(jsonb_build_object('speech_message', s.speech_message))
    order by scene.ordinal
  ), '[]'::jsonb)
  from jsonb_array_elements(pesca.character_beach_scene(p_actor)) with ordinality as scene(row, ordinal)
  join pesca.sticker_placements s on s.id = (scene.row->>'id')::uuid and s.event_id = pesca.current_event_id();
$$;

create or replace function pesca.organizer_rows(p_actor text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when pesca.is_organizer(p_actor) then coalesce(
    (select jsonb_agg(to_jsonb(r) || jsonb_build_object(
      'guest_profiles', jsonb_build_object('full_name', p.full_name),
      'sticker_message', s.speech_message
    ) order by r.created_at, r.id)
     from pesca.rsvps r
     join pesca.guest_profiles p on p.event_id = r.event_id and p.id = r.guest_id
     left join pesca.sticker_placements s on s.event_id = r.event_id and s.guest_id = r.guest_id
       and s.scene_id = 'copacabana' and r.public_visibility_consent
     where r.event_id = pesca.current_event_id()), '[]'::jsonb)
  end;
$$;

create function pesca.remove_sticker_message(p_actor text, p_rsvp uuid, p_message text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  owner_id text;
begin
  if not pesca.is_organizer(p_actor) then return jsonb_build_object('ok',false,'code','forbidden'); end if;
  if not pesca.lock_event_for_write() then return jsonb_build_object('ok',false,'code','stale_event'); end if;
  if not pesca.consume_rate(p_actor, 'moderation', 30) then return jsonb_build_object('ok',false,'code','rate_limited'); end if;
  select guest_id into owner_id from pesca.rsvps
  where event_id = pesca.current_event_id() and id = p_rsvp and public_visibility_consent for update;
  update pesca.sticker_placements set speech_message = null, updated_at = now()
  where event_id = pesca.current_event_id() and guest_id = owner_id
    and scene_id = 'copacabana' and speech_message = p_message;
  return jsonb_build_object('ok', found);
end;
$$;

revoke all on function pesca.write_beach_placement(text,text,text,numeric,numeric,uuid,jsonb,boolean,text),
  pesca.character_beach_scene_with_messages(text), pesca.remove_sticker_message(text,uuid,text) from public;
grant execute on function pesca.write_beach_placement(text,text,text,numeric,numeric,uuid,jsonb,boolean,text),
  pesca.character_beach_scene_with_messages(text), pesca.remove_sticker_message(text,uuid,text) to pesca_runtime;
