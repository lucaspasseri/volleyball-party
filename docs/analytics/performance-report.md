# Analytics performance report

## CI timeout investigation

The [original CI failure](https://github.com/lucaspasseri/volleyball-party/actions/runs/46336530454) timed out at the five-second 40,000-event report assertion. PostgreSQL 16 diagnostic plans showed a generic plan underestimating the materialized event set and using expensive nested loops: the instrumented query took about 27 seconds. Migration 023 forces custom plans for `pesca.analytics_report` and disables JIT for that function, avoiding roughly two seconds of compilation observed on the runner. The instrumented custom plan used hash joins and took about 205 ms; the captures are not a controlled speedup comparison. Repeated same-connection and section-filtered regression tests retain the five-second budget. The [standard PostgreSQL 16 CI run passed](https://github.com/lucaspasseri/volleyball-party/actions/runs/46356740728). The separate diagnostic branch and workflow are temporary and are not part of the application branch.

On the separate benchmark fixture, the current 28-day overview on the same machine used `shared_buffers=128MB` and `work_mem=4MB`. First / warm median / slowest times in milliseconds were 8.71 / 5.79 / 17.27 at 1,000 events, 38.50 / 36.80 / 38.50 at 10,000, 170.81 / 169.49 / 210.05 at 40,000, and 460.63 / 453.04 / 497.87 at 100,000. These are not before/after optimization measurements.

Run `npm run analytics:benchmark` to create a private local PostgreSQL cluster, seed 1,000, 10,000, 40,000 and 100,000 deterministic events and compare the migration 009 and 011 baseline queries with the current SQL. The overview measurements include the first, warm median and slowest of six executions. The benchmark asserts that the behavioral projections decode to identical inputs and that the existing overview values agree on this fixture, where activity intervals do not overlap. Separate correctness tests exercise activity overlap and changed conversion eligibility. This benchmark fixture differs from the 40,000-event timeout regression fixture.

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

## Goal 7 daily mart

`npm run analytics:benchmark` also applies migrations 016–017 and measures the daily platform. It compares the exact Goal 6 overview from migration 013 with the current query using clean published buckets. It separately compares the indexed curated rollup with a direct persisted daily read. Both comparisons assert equal JSON content. The synthetic source covers 28 days in July 2026 with ten events per session and repeating visitors. Incremental tests insert one late event on the first day. Backfill measures the first three days after that insert.

The run used PostgreSQL 18.7 and Node 22.23.3 on Apple Silicon macOS with 64 GiB host memory, 128 MiB `shared_buffers`, 4 MiB `work_mem` and a local Unix socket. Read times are warm medians of five wall-clock samples. Each processing time is one measured operation on the loaded fixture, including the lock, work transaction, reconciliation and commit. Hosted request latency requires a separate measurement.

| Measure | 1,000 events | 10,000 events | 100,000 events |
| --- | ---: | ---: | ---: |
| Goal 6 overview, 28 days | 4.63 ms | 33.10 ms | 410.97 ms |
| Published-bucket overview, 28 days | 14.88 ms | 25.48 ms | 328.32 ms |
| Curated daily rollup | 1.46 ms | 6.87 ms | 70.11 ms |
| Persisted daily read | 0.28 ms | 0.32 ms | 0.25 ms |
| Full processing | 6.21 ms | 21.48 ms | 209.63 ms |
| One-day incremental processing | 1.25 ms | 2.58 ms | 5.65 ms |
| Three-day backfill | 1.18 ms | 3.30 ms | 14.43 ms |
| Source events recomputed for increment | 41 | 361 | 3,581 |
| Daily table and indexes | 64 KiB | 72 KiB | 88 KiB |
| Total new physical tables and indexes | 144 KiB | 152 KiB | 168 KiB |
| Raw table and indexes | 616 KiB | 4.36 MiB | 46.66 MiB |

The direct daily read stays below 1 ms across these volumes. At 100,000 events the full overview is about 20% faster, and a one-day refresh takes 5.65 ms versus 209.63 ms for all retained days. The 1,000-event published-bucket overview is 10.25 ms slower in this run. Period counts and attribution remain live in both overview versions. At 100,000 events the new tables and indexes occupy about 0.35% of raw relation storage. The view has no physical event copy.

Storage numbers include PostgreSQL relation and index allocation, and some job history from earlier benchmark sizes. Historical job growth, concurrent ingestion throughput, trigger overhead in isolation, network latency, hosted compute wake-up and scheduled job startup need deployment-scale observations.
