begin;
insert into pesca.organizers (user_id) values ('behavior-organizer');
truncate pesca.analytics_ingestion_limit;
\ir ../fixtures/analytics-spatial.sql
\ir ../fixtures/analytics-behavioral.sql

set local time zone 'Asia/Tokyo';
set local role pesca_runtime;
do $$
declare
  actor constant text := 'behavior-organizer';
  source jsonb;
  during_midnight jsonb;
  event jsonb := jsonb_build_object('id',gen_random_uuid(),'name','session_activity',
    'visitorId',gen_random_uuid(),'sessionId',gen_random_uuid(),'occurredAt',statement_timestamp(),
    'pagePath','/','version',2,'properties','{"activeSeconds":2,"intervals":[{"fromMs":2500,"toMs":0,"section":"onde"}]}'::jsonb);
begin
  assert not has_table_privilege('pesca_runtime','pesca.analytics_events','select');
  assert not has_function_privilege('pesca_untrusted','pesca.analytics_behavioral_source(text,date,date,integer,text)','execute');
  assert pesca.analytics_behavioral_source('guest','2026-11-10','2026-11-16',24,'day') is null;
  assert pesca.analytics_behavioral_source(actor,'2026-11-10','2027-11-16',24,'day') is null;
  assert pesca.analytics_behavioral_source(actor,'2026-11-01','2026-11-16',24,'hour') is null;
  source := pesca.analytics_behavioral_source(actor,'2026-11-10','2026-11-16',24,'day');
  assert source->>'status' = 'ok';
  assert jsonb_array_length(source->'buckets') = 7;
  assert jsonb_array_length(source->'sessions') = 114;
  assert (select count(*) from jsonb_array_elements(source->'sessions') s where (s->>'returning')::boolean) = 6;
  assert source::text not like '%placementId%' and source::text not like '%confirmedGuests%';
  during_midnight := pesca.analytics_behavioral_source(actor,'2026-11-10','2026-11-10',24,'hour');
  assert jsonb_array_length(during_midnight->'buckets') = 24;
  assert during_midnight->'sessions' @> '[{"session":"93000000-0000-4000-8000-000000000000","events":[{"name":"sticker_placed"}]}]';
  source := pesca.analytics_behavioral_source(actor,'2026-11-11','2026-11-11',24,'day');
  assert not source->'sessions' @> '[{"session":"93000000-0000-4000-8000-000000000000"}]';

  assert pesca.ingest_analytics_events(jsonb_build_array(event),'tablet') = 1;
  assert pesca.ingest_analytics_events(jsonb_build_array(event),'mobile') = 0;
  begin
    perform pesca.ingest_analytics_events(jsonb_build_array(event || jsonb_build_object(
      'id',gen_random_uuid(),'properties','{"activeSeconds":2,"intervals":[{"fromMs":3000,"toMs":1000},{"fromMs":1500,"toMs":0}]}'::jsonb
    )), 'unknown');
    raise exception 'overlapping activity accepted';
  exception when check_violation then null;
  end;
  begin
    perform pesca.ingest_analytics_events(jsonb_build_array(event || jsonb_build_object('name','rsvp_completed')), 'desktop');
    raise exception 'browser completion accepted';
  exception when raise_exception then
    if sqlerrm <> 'invalid browser event type' then raise; end if;
  end;
end $$;
rollback;
