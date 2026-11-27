# Analytics performance report

Run `npm run analytics:benchmark` to create a private local PostgreSQL cluster, seed 1,000, 10,000 and 100,000 deterministic events and compare the migration 009 and 011 baseline queries with the current SQL. The benchmark asserts that the behavioral projections decode to identical inputs and that the existing overview values agree on this fixture, where activity intervals do not overlap. Separate correctness tests exercise activity overlap and changed conversion eligibility.

Measurements use PostgreSQL 18.7 on Apple Silicon macOS with 64 GiB host RAM, `shared_buffers=128MB`, `work_mem=4MB`, Node 22.23.3 and a local Unix socket. Each operation reports its first call and the median of five subsequent calls. The first call includes some initialization on a warm database after fixture loading. Neon compute wake-up, network transit, Netlify startup, authentication and browser rendering require deployment measurements.

## Query and projection timings

Wall-clock milliseconds include PostgreSQL, socket transfer and pg JSON decoding. The date range is 1–28 July 2026 in São Paulo unless marked as one day. Behavioral payload sizes are uncompressed JSON bytes. Spatial and ingestion timings are shown as reference values.

| Operation | 1,000 events | 10,000 events | 100,000 events |
| --- | ---: | ---: | ---: |
| Overview, 28 days before → after | 4.69 → 5.27 | 29.37 → 33.45 | 365.54 → 438.03 |
| Overview, one day before → after | 0.58 → 0.57 | 1.21 → 1.64 | 10.65 → 11.57 |
| Behavioral SQL and transfer before → after | 9.35 → 6.04 | 90.29 → 58.51 | 977.47 → 641.76 |
| Behavioral response bytes before → after | 173,445 → 94,445 | 1,729,995 → 939,995 | 17,295,495 → 9,395,495 |
| Behavioral validation and decoding before → after | 1.11 → 0.68 | 3.38 → 4.48 | 38.11 → 47.26 |
| Behavioral transformations before → after | 3.42 → 2.79 | 21.38 → 21.74 | 273.37 → 262.00 |
| Spatial aggregate and heatmap retrieval | 3.58 | 31.22 | 323.81 |
| Ingestion, 20-event batch before → after | 0.55 → 0.43 | 0.70 → 0.54 | 0.44 → 0.44 |

At 100,000 events, the compact behavioral format cut query-and-transfer time by 34% and payload size by 46%. The underlying filters, timestamps, tie-breaks and domain calculations stayed the same. The first call for this query went from 1,007.87 ms to 599.96 ms. TypeScript validation adds about 9 ms at this size, and aggregation and journey reconstruction remained in the same range. The report refuses periods exceeding the row or interval budget.

The overview now unions activity intervals and counts browser/session pairs consistently. The first implementation repeatedly sorted distinct composites and constructed JSON for legacy samples. The final version groups timeline sessions before visitor aggregation and builds legacy ranges directly. At 100,000 events the full-range median was 438.03 ms versus 365.54 ms before Goal 6, a 20% cost for the corrected semantics. The one-day query remained below 12 ms in this run. The original reveal pairing stayed in place after inspection confirmed the unique exposure index already limits each reveal to one matching exposure per session.

At 100,000 events, `EXPLAIN (ANALYZE, BUFFERS)` used a bitmap index path on `analytics_events_occurred` for 3,580 rows on one day and a sequential scan when selecting all rows. Predicate-only execution was 0.578 ms and 9.751 ms respectively. The existing index covers the measured selective range. The SQL functions return aggregates in a single call per report. The overview payload stayed near 10 KB and the spatial payload remained below 8 KB on the largest fixture. Spatial chart contours already use memoized, bounded grid data. The browser suites cover rendering and filtering on desktop and mobile. Comparable browser timing and production serving latency remain unmeasured.

The benchmark runs sequential ingestion statements against a warm local instance. Singleton rate-bucket contention remains unmeasured at production concurrency. PostgreSQL tests independently verify concurrent request deduplication. Use the structured query latency and ingestion logs to inspect deploy behavior.
