\set ON_ERROR_STOP on
begin;

set local role pesca_untrusted;
do $$ begin
  begin perform pesca.ingest_analytics_events('[]'); raise exception 'Untrusted role ingested analytics'; exception when insufficient_privilege then null; end;
end $$;
reset role;

set local role pesca_runtime;
do $$
declare
  v_id uuid := 'e3a30339-cd42-46f5-a21c-210921cadbe0';
  v_visitor uuid := '0a54cf29-7484-4d10-bd5f-0e5ec364b439';
  v_session uuid := 'ab9356b1-a574-4ef1-bd6b-35f34b863686';
  v_conversion uuid := 'e3a30339-cd42-86f5-a21c-210921cadbe0';
  payload jsonb;
begin
  begin perform * from pesca.analytics_events; raise exception 'Runtime read analytics'; exception when insufficient_privilege then null; end;
  begin delete from pesca.analytics_events; raise exception 'Runtime deleted analytics'; exception when insufficient_privilege then null; end;

  payload := jsonb_build_array(jsonb_build_object('id', v_id, 'name', 'page_viewed', 'visitorId', v_visitor,
    'sessionId', v_session, 'occurredAt', statement_timestamp() - interval '1 second', 'pagePath', '/',
    'properties', '{}'::jsonb, 'version', 1));
  if pesca.ingest_analytics_events(payload || payload) is distinct from 1 then raise exception 'Batch duplicate persisted'; end if;
  if pesca.ingest_analytics_events(payload) is distinct from 0 then raise exception 'Replay duplicate persisted'; end if;

  begin
    perform pesca.ingest_analytics_events(jsonb_set(payload, '{0,name}', '"rsvp_completed"'));
    raise exception 'Public ingestion accepted RSVP';
  exception when raise_exception then
    if sqlerrm <> 'invalid browser event type' then raise; end if;
  end;

  begin
    perform pesca.ingest_analytics_events(jsonb_set(jsonb_set(payload, '{0,id}', to_jsonb(gen_random_uuid())),
      '{0,properties}', '{"email":"guest@example.test"}'));
    raise exception 'Sensitive property persisted';
  exception when check_violation then null;
  end;

  begin
    perform pesca.record_rsvp_completed(v_conversion, v_visitor, v_session, statement_timestamp());
    raise exception 'Runtime could fabricate an RSVP completion';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
-- Simulate a retained pre-migration conversion written by the legacy function.
select pesca.record_rsvp_completed(
  'e3a30339-cd42-86f5-a21c-210921cadbe0', '0a54cf29-7484-4d10-bd5f-0e5ec364b439',
  'ab9356b1-a574-4ef1-bd6b-35f34b863686', statement_timestamp());

do $$ begin
  if (select count(*) from pesca.analytics_events) <> 2 then raise exception 'Unexpected number of analytics events'; end if;
  if not exists (select 1 from pesca.analytics_events where name = 'page_viewed' and section is null
    and occurred_at < ingested_at and properties = '{}'::jsonb and schema_version = 1) then
    raise exception 'Browser event metadata was not persisted';
  end if;
  if not exists (select 1 from pesca.analytics_events where name = 'rsvp_completed' and section = 'presenca'
    and visitor_id = '0a54cf29-7484-4d10-bd5f-0e5ec364b439' and properties = '{}'::jsonb) then
    raise exception 'Trusted conversion did not retain its first identity';
  end if;
end $$;

update pesca.analytics_ingestion_limit set requests = 240, window_start = clock_timestamp() + interval '1 minute';
set local role pesca_runtime;
do $$ begin
  if pesca.ingest_analytics_events('[{"name":"page_viewed"}]') is not null then raise exception 'Global rate limit ignored'; end if;
end $$;
reset role;

-- Seed one expired event and one current event for the operator CLI assertions.
update pesca.analytics_events set ingested_at = statement_timestamp() - interval '91 days'
where name = 'page_viewed';
commit;

begin;
truncate pesca.analytics_ingestion_limit;
set local role pesca_runtime;
do $$
declare
  payload jsonb;
  sticker jsonb := '{"scene":"copacabana-v1","stickerId":"coco","collectionId":"beach","x":0.4,"y":0.6}';
begin
  payload := jsonb_build_object('id', gen_random_uuid(), 'name', 'section_viewed',
    'visitorId', gen_random_uuid(), 'sessionId', gen_random_uuid(), 'occurredAt', statement_timestamp(),
    'pagePath', '/', 'section', 'presenca', 'properties', '{}'::jsonb, 'version', 1);
  if pesca.ingest_analytics_events(jsonb_build_array(payload)) is distinct from 1
    or pesca.ingest_analytics_events(jsonb_build_array(payload || jsonb_build_object('id',gen_random_uuid()))) is distinct from 0
    or pesca.ingest_analytics_events(jsonb_build_array(payload || jsonb_build_object('id',gen_random_uuid(),'section','como'))) is distinct from 1
    or pesca.ingest_analytics_events(jsonb_build_array(payload || jsonb_build_object('id',gen_random_uuid(),'sessionId',gen_random_uuid()))) is distinct from 1 then
    raise exception 'Section views did not deduplicate per session and section';
  end if;

  payload := payload || jsonb_build_object('name','confirmation_list_revealed','properties','{"confirmedGuests":3}'::jsonb);
  if pesca.ingest_analytics_events(jsonb_build_array(payload || jsonb_build_object('id',gen_random_uuid()))) is distinct from 1
    or pesca.ingest_analytics_events(jsonb_build_array(payload || jsonb_build_object('id',gen_random_uuid()))) is distinct from 1 then
    raise exception 'Intentional reveals were deduplicated';
  end if;

  payload := payload || jsonb_build_object('name','sticker_placed','section','expectativas','properties',sticker);
  if pesca.ingest_analytics_events(jsonb_build_array(payload || jsonb_build_object('id',gen_random_uuid()))) is distinct from 1 then
    raise exception 'Valid sticker event rejected';
  end if;
  for sticker in select jsonb_array_elements(jsonb_build_array(
    sticker || '{"imageUrl":"https://example.test/private"}'::jsonb,
    sticker || '{"x":1.1}'::jsonb,
    sticker || '{"collectionId":"haikyu"}'::jsonb,
    sticker || '{"placementId":null}'::jsonb,
    sticker - 'y'
  )) loop
    begin
      perform pesca.ingest_analytics_events(jsonb_build_array(payload || jsonb_build_object('id',gen_random_uuid(),'properties',sticker)));
      raise exception 'Invalid sticker payload persisted: %', sticker;
    exception when check_violation then null;
    end;
  end loop;
end $$;
reset role;
do $$ begin
  if (select count(*) from pesca.analytics_events where name = 'section_viewed' and section = 'presenca') <> 2
    or (select count(*) from pesca.analytics_events where name = 'confirmation_list_revealed' and section = 'presenca') <> 2
    or not exists (select from pesca.analytics_events where name = 'sticker_placed' and section = 'expectativas'
      and properties->'x' = '0.4'::jsonb and properties->'y' = '0.6'::jsonb) then
    raise exception 'Behavioral properties or sections were not persisted';
  end if;
end $$;
rollback;
