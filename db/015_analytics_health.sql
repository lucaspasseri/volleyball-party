-- Narrow, organizer-only projection. The runtime role keeps function-only access.
create function pesca.analytics_health(p_actor text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  last_ingested timestamptz;
  last_occurred timestamptz;
  probe_day constant date := date '2000-01-01';
begin
  if not pesca.is_organizer(p_actor) then return null; end if;
  select ingested_at, occurred_at into last_ingested, last_occurred
  from pesca.analytics_events order by ingested_at desc, id desc limit 1;
  return jsonb_build_object(
    'ingestionConfigured', has_function_privilege(session_user, 'pesca.ingest_analytics_events(jsonb,text)', 'EXECUTE'),
    'reportingReady', has_function_privilege(session_user, 'pesca.analytics_report(text,date,date,text,text)', 'EXECUTE')
      and has_function_privilege(session_user, 'pesca.analytics_spatial_report(text,date,date,text,text,text,text,text)', 'EXECUTE')
      and has_function_privilege(session_user, 'pesca.analytics_behavioral_source_v2(text,date,date,integer,text)', 'EXECUTE')
      and pesca.analytics_report(p_actor, probe_day, probe_day, 'day', null) is not null
      and pesca.analytics_spatial_report(p_actor, probe_day, probe_day, 'copacabana-v1', null, null, null, null) is not null
      and pesca.analytics_behavioral_source_v2(p_actor, probe_day, probe_day, 1, 'day') is not null,
    'lastPersistedAt', last_ingested,
    'lastPersistedOccurredAt', last_occurred
  );
end;
$$;

revoke all on function pesca.analytics_health(text) from public, pesca_runtime;
grant execute on function pesca.analytics_health(text) to pesca_runtime;
