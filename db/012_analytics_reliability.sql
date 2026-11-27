-- The HTTP JSON envelope is capped at 8 KiB. PostgreSQL reserializes JSONB
-- with additional whitespace, so keep a separate defensive database ceiling.
create or replace function pesca.ingest_analytics_events(p_events jsonb, p_device text) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  minute_start timestamptz := date_trunc('minute', clock_timestamp());
  inserted integer;
begin
  if jsonb_typeof(p_events) is distinct from 'array' then
    raise exception 'invalid analytics batch';
  end if;
  if jsonb_array_length(p_events) not between 1 and 20 or octet_length(p_events::text) > 16384 then
    raise exception 'invalid analytics batch';
  end if;
  if exists (select 1 from jsonb_array_elements(p_events) as event where coalesce(event->>'name', '') not in (
    'page_viewed','session_activity','section_viewed','navigation_clicked','confirmation_list_viewed',
    'confirmation_list_revealed','confirmation_list_hidden','confirmation_list_load_failed',
    'rsvp_section_viewed','rsvp_started','rsvp_submitted','rsvp_failed','playground_viewed',
    'sticker_picker_opened','sticker_selected','sticker_placed','sticker_repositioned','sticker_removed',
    'section_revisited','calendar_clicked','map_clicked'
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

  insert into pesca.analytics_events (id, name, visitor_id, session_id, occurred_at, page_path, section, properties, schema_version, device)
  select id, name, "visitorId", "sessionId", "occurredAt", "pagePath", section, properties, version, p_device
  from jsonb_to_recordset(p_events) as event(
    id uuid, name text, "visitorId" uuid, "sessionId" uuid, "occurredAt" timestamptz,
    "pagePath" text, section text, properties jsonb, version smallint
  )
  on conflict do nothing;
  get diagnostics inserted = row_count;
  return inserted;
end;
$$;

-- Preserve the v1 Node HMAC recipe so retained pre-migration events win conflicts.
create function pesca.analytics_rsvp_event_id(p_rsvp uuid, p_key text)
returns uuid language sql immutable strict set search_path = '' as $$
  select (substr(digest, 1, 12) || '8' || substr(digest, 14, 3)
    || substr('89ab', (strpos('0123456789abcdef', substr(digest, 17, 1)) - 1) % 4 + 1, 1)
    || substr(digest, 18, 15))::uuid
  from (select encode(extensions.hmac(
    convert_to('rsvp_completed:v1:' || p_rsvp::text, 'UTF8'), decode(p_key, 'hex'), 'sha256'
  ), 'hex') as digest) as hashed;
$$;

-- The application passes the key only for a valid, consented identity.
create function pesca.save_rsvp_with_analytics(
  p_actor text, p_input jsonb, p_invite_code text, p_visitor uuid, p_session uuid, p_key text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  saved jsonb;
  event_id uuid;
  saved_at timestamptz;
  inserted integer;
  outcome text;
  previous_lock_timeout text;
begin
  saved := pesca.save_rsvp(p_actor, p_input, p_invite_code);
  if saved->'ok' is distinct from 'true'::jsonb then return saved; end if;
  if p_visitor is null or p_session is null or p_key is null or p_key !~ '^[0-9a-fA-F]{64}$'
    or p_visitor::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab]'
    or p_session::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab]'
  then return saved; end if;

  begin
    previous_lock_timeout := current_setting('lock_timeout');
    perform set_config('lock_timeout', '250ms', true);
    saved_at := clock_timestamp();
    event_id := pesca.analytics_rsvp_event_id((saved#>>'{rsvp,id}')::uuid, p_key);
    insert into pesca.analytics_events
      (id, name, visitor_id, session_id, occurred_at, ingested_at, page_path, section,
       properties, schema_version, attendance_confirmed)
    values (event_id, 'rsvp_completed', p_visitor, p_session, saved_at, saved_at,
      '/', 'presenca', '{}'::jsonb, 1, saved#>>'{rsvp,attendance_status}' = 'going')
    on conflict (id) do nothing;
    get diagnostics inserted = row_count;
    outcome := case when inserted = 1 then 'inserted' else 'duplicate' end;
    perform set_config('lock_timeout', previous_lock_timeout, true);
  exception when others then
    -- The subtransaction rolls back just the analytics insert. Return a fixed
    -- classification so exception detail and query parameters stay private.
    outcome := 'analytics_write';
  end;
  return saved || jsonb_build_object('analytics_status', outcome);
end;
$$;

revoke all on function pesca.analytics_rsvp_event_id(uuid,text),
  pesca.save_rsvp_with_analytics(text,jsonb,text,uuid,uuid,text),
  pesca.record_rsvp_completed(uuid,uuid,uuid,timestamptz),
  pesca.record_rsvp_completed(uuid,uuid,uuid,timestamptz,boolean)
  from public, pesca_runtime;
grant execute on function pesca.save_rsvp_with_analytics(text,jsonb,text,uuid,uuid,text) to pesca_runtime;
