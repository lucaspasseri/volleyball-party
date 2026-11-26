create function pesca.analytics_unit_coordinate(value jsonb) returns boolean
language sql immutable strict set search_path = '' as $$
  select case when jsonb_typeof(value) = 'number' then value::numeric between 0 and 1 else false end;
$$;

-- The migration freezes the v1 catalog. Keep new catalog additions in sync
-- with the browser contract so database writes also reject arbitrary strings.
create function pesca.analytics_sticker_collection(sticker text) returns text
language sql immutable strict set search_path = '' as $$
  select case
    when sticker in ('levantadora','foguete','paredao','siri','capita','mergulho','saque','cortada','manchete','largadinha',
      'bloqueio','salva-vidas','surfista','gaivota','tchibum','crawl','embaixadinha','calcadao','soneca','capivara',
      'protetor','milho','cadeirinha','leque','ponto','coco','brinde','selfie','passinho','cooler') then 'beach'
    when sticker in ('golpe-da-mare','maga-do-mormaco','ronin-do-milho','capita-do-coco','mecha-bloqueio',
      'axolote-surfista','goleira-lunar','rei-da-bicicleta','enterrada-solar','saque-de-raquete','rodas-na-orla',
      'campea-sobre-rodas','nadador-torpedo','guitarra-de-concha','diva-do-vento','dj-do-isopor','baixo-da-onda',
      'sanfona-de-sol','rap-do-picole','rainha-do-tambor','astronauta-de-boia','detetive-de-canga','chef-do-arcade',
      'vampira-do-sol','monstro-da-selfie','cavaleira-do-fliper') then 'pop-culture'
    when sticker in ('hinata','kageyama','nishinoya','tsukishima','tanaka','daichi') then 'haikyu'
    when sticker in ('goku','vegeta','piccolo','krillin','roshi','gohan') then 'dragon-ball-z'
    when sticker in ('giba','marcelinho','serginho') then 'lendas-quadra'
    when sticker in ('emanuel','ricardo','alison') then 'lendas-praia'
    when sticker in ('sonic','tails','ryu','chunli') then 'games'
    when sticker = 'personalized' then 'personalized'
  end;
$$;

create function pesca.valid_invitation_behavior(event text, section text, props jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(
    jsonb_typeof(props) = 'object' and case
      when event in ('section_viewed', 'navigation_clicked') then
        section in ('inicio','quando','onde','como','presenca','expectativas')
        and case when event = 'section_viewed' then props = '{}'::jsonb else
          props - array['source','currentSection'] = '{}'::jsonb
          and props->>'source' in ('brand','desktop','mobile','cta')
          and (not (props ? 'currentSection') or props->>'currentSection' in ('inicio','quando','onde','como','presenca','expectativas'))
        end
      when event in ('confirmation_list_viewed','confirmation_list_revealed','confirmation_list_hidden',
        'confirmation_list_load_failed','rsvp_section_viewed','rsvp_started','rsvp_submitted','rsvp_failed') then
        section = 'presenca' and case
          when event = 'confirmation_list_revealed' then
            props - 'confirmedGuests' = '{}'::jsonb
            and case when jsonb_typeof(props->'confirmedGuests') = 'number' then
              (props->'confirmedGuests')::numeric between 0 and 9007199254740991
              and trunc((props->'confirmedGuests')::numeric) = (props->'confirmedGuests')::numeric
            else false end
          when event = 'rsvp_failed' then
            props - 'category' = '{}'::jsonb
            and props->>'category' in ('validation','session_expired','invite_required','rate_limited','unavailable','network','sign_in')
          else props = '{}'::jsonb
        end
      when event in ('playground_viewed','sticker_picker_opened','sticker_selected',
        'sticker_placed','sticker_repositioned','sticker_removed') then
        section = 'expectativas' and props->>'scene' = 'copacabana-v1' and case
          when event in ('playground_viewed','sticker_picker_opened') then props - 'scene' = '{}'::jsonb
          else
            props->>'collectionId' = pesca.analytics_sticker_collection(props->>'stickerId')
            and (not (props ? 'placementId') or props->>'placementId' ~* '^[a-f0-9]{8}-[a-f0-9]{4}-8[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$')
            and case
              when event = 'sticker_selected' then props - array['scene','stickerId','collectionId'] = '{}'::jsonb
              when event = 'sticker_removed' then
                props->>'stickerId' = 'personalized' and props - array['scene','stickerId','collectionId','placementId'] = '{}'::jsonb
              else
                pesca.analytics_unit_coordinate(props->'x') and pesca.analytics_unit_coordinate(props->'y')
                and case when event = 'sticker_placed' then
                  props - array['scene','stickerId','collectionId','placementId','x','y'] = '{}'::jsonb
                else
                  props - array['scene','stickerId','collectionId','placementId','x','y','previousX','previousY'] = '{}'::jsonb
                  and pesca.analytics_unit_coordinate(props->'previousX') and pesca.analytics_unit_coordinate(props->'previousY')
                  and (props->'x' <> props->'previousX' or props->'y' <> props->'previousY')
                end
            end
        end
      else false
    end, false);
$$;

alter table pesca.analytics_events drop constraint analytics_event_shape,
  add constraint analytics_event_shape check (
    (name = 'page_viewed' and section is null and properties = '{}'::jsonb
      and substr(id::text, 15, 1) = '4')
    or (name = 'session_activity' and section is null and
      case when jsonb_typeof(properties->'activeSeconds') = 'number' then
        properties = jsonb_build_object('activeSeconds', properties->'activeSeconds')
        and (properties->>'activeSeconds') ~ '^([1-9]|1[0-5])$'
        else false end and substr(id::text, 15, 1) = '4')
    or (name = 'rsvp_completed' and section is not distinct from 'presenca'
      and properties = '{}'::jsonb and substr(id::text, 15, 1) = '8')
    or (substr(id::text, 15, 1) = '4' and pesca.valid_invitation_behavior(name, section, properties))
  );

create unique index analytics_session_exposure_once on pesca.analytics_events (session_id, name, section)
  where name in ('section_viewed','confirmation_list_viewed','rsvp_section_viewed','rsvp_started','playground_viewed');

create or replace function pesca.ingest_analytics_events(p_events jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  minute_start timestamptz := date_trunc('minute', clock_timestamp());
  inserted integer;
begin
  if jsonb_typeof(p_events) is distinct from 'array' then
    raise exception 'invalid analytics batch';
  end if;
  if jsonb_array_length(p_events) not between 1 and 20 or octet_length(p_events::text) > 8192 then
    raise exception 'invalid analytics batch';
  end if;
  if exists (select 1 from jsonb_array_elements(p_events) as event where coalesce(event->>'name', '') not in (
    'page_viewed','session_activity','section_viewed','navigation_clicked','confirmation_list_viewed',
    'confirmation_list_revealed','confirmation_list_hidden','confirmation_list_load_failed',
    'rsvp_section_viewed','rsvp_started','rsvp_submitted','rsvp_failed','playground_viewed',
    'sticker_picker_opened','sticker_selected','sticker_placed','sticker_repositioned','sticker_removed'
  )) then
    raise exception 'invalid browser event type';
  end if;

  insert into pesca.analytics_ingestion_limit as rate (window_start, requests)
  values (minute_start, 1)
  on conflict (singleton) do update
    set window_start = greatest(rate.window_start, excluded.window_start),
        requests = case when rate.window_start < excluded.window_start then 1 else rate.requests + 1 end
  where rate.window_start < excluded.window_start or rate.requests < 240;
  if not found then return null; end if;

  insert into pesca.analytics_events (id, name, visitor_id, session_id, occurred_at, page_path, section, properties, schema_version)
  select id, name, "visitorId", "sessionId", "occurredAt", "pagePath", section, properties, version
  from jsonb_to_recordset(p_events) as event(
    id uuid, name text, "visitorId" uuid, "sessionId" uuid, "occurredAt" timestamptz,
    "pagePath" text, section text, properties jsonb, version smallint
  )
  on conflict do nothing;
  get diagnostics inserted = row_count;
  return inserted;
end;
$$;
