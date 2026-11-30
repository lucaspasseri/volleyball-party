-- The report's date range and optional section determine the size of its
-- materialized event set. A generic plan can vastly underestimate that set
-- and repeatedly scan it in nested-loop joins on PostgreSQL 16.
alter function pesca.analytics_report(text, date, date, text, text)
  set plan_cache_mode = force_custom_plan;
