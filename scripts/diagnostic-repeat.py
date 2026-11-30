from pathlib import Path

# This changes only the disposable checkout. The original first execution and
# its assertions remain intact; subsequent calls provide warm-run samples.
fixture = Path("tests/database/analytics-report.sql")
sql = fixture.read_text()
assert sql.count("rollback;") == 1
sql = """load 'auto_explain';
set auto_explain.log_min_duration = '100ms';
set auto_explain.log_analyze = on;
set auto_explain.log_buffers = on;
set auto_explain.log_settings = on;
set auto_explain.log_nested_statements = on;
set client_min_messages = log;
""" + sql
sql = sql.replace("begin;", "begin;\n\\timing on", 1)
sql = sql.replace("rollback;", """
do $$
declare
  started timestamptz;
  report jsonb;
begin
  for iteration in 1..5 loop
    started := clock_timestamp();
    report := pesca.analytics_report('analytics-organizer', '2026-07-01', '2026-07-31', 'day', null);
    raise notice 'warm report %: % ms', iteration, extract(epoch from clock_timestamp() - started) * 1000;
    assert report->'overview' @> '{"events":40000,"sessions":8000,"visitors":2000,"returning":2000}';
    assert report->'guestList' @> '{"paired":2000,"meanSeconds":480000}';
  end loop;
end $$;
rollback;
""")
fixture.write_text(sql)
