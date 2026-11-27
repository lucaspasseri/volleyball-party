# Goal 7 implementation report

## 1. Executive summary

The application now has a reusable analytical fact view, an incrementally refreshed daily mart, and an organizer Data Studio. PostgreSQL maintains the daily publication and records its provenance. A bounded pipeline supports historical rebuilding, validation, recovery, and reconciliation. Organizers can explore lineage, compare results, and export four approved datasets and four report templates while the existing dashboards retain their Goal 6 definitions.

## 2. Architecture

The previous overview calculated every bucket from retained events. Migration 016 introduces a layered source, curated projection and persisted daily output. Migration 017 uses clean published buckets for the daily unfiltered overview and keeps the event computation available for other selections and pending dates. Behavioral and spatial reports continue to use their existing projections and privacy rules.

```mermaid
flowchart LR
  A[(Accepted events)] --> B[Event fact view]
  A --> C[Behavioral and spatial projections]
  A --> D[Transactional dirty-day queue]
  B --> E[Daily rollup and verification]
  D --> E
  E --> F[(Daily mart and run checkpoint)]
  B --> G[Live overview metrics]
  F --> G
  F --> H[Data Studio exports]
  C --> H
  G --> H
```

See the [architecture and lineage diagrams](data-platform.md) and [original audit](data-engineering-audit.md).

## 3. Analytical data models

`analytics_events` is the accepted-event fact. `analytics_event_fact` is its calendar-eligible projection with a stable identity, occurrence and receipt times, and separate versioned activity fields. `analytics_daily` is the reusable calendar-day aggregate for counts, browsers, browser/session pairs, sticker interactors and event types. The publish UUID and date key identify partition lineage.

Reusable query-time models provide the period and section grain, ordered session and funnel cohorts, and approved spatial cells. Date, event name, section and browser/session keys support grouping. The existing layout/region and sticker catalogs preserve meaning across display changes. The [model catalog](data-platform.md#fact-grains-and-keys) lists grains, keys, dimensions, source, consumer, refresh and coverage for each model.

## 4. Transformations

The CLI locks the direct connection and creates a durable run in PostgreSQL. A repeatable-read transaction aggregates retained facts, stages replacement through transactional writes, checks the resulting rows against independent Bronze metrics, and commits the rows and checkpoint together. Full processing is the initial load. Incremental processing recalculates bounded batches of dates, and explicit backfills target inclusive São Paulo calendar ranges. The change queue observes inserts, corrections, deletions and truncations at source commit. A change can invalidate a historical date after it was published. Retries handle serialization or lock conflicts without changing a failed checkpoint. The [pipeline lineage and recovery diagram](data-platform.md#processing-lineage-and-recovery) shows the paths.

## 5. Engineering decisions

Views share field interpretation without duplicating pseudonymous events. An ordinary aggregate table supports date replacement, foreign-keyed run lineage and dirty-range coverage within one transaction. A materialized view would add a separate refresh and require recomputing all dates. SQL handles indexed retrieval, set-based grouping, validation and atomic commits. TypeScript coordinates execution and reuses the session, funnel and privacy logic that already defines the reports.

Period distinct metrics, ratios, intervals and case-specific filtering continue to use eligible facts. An hourly opt-in job suits the small campaign workload and preserves the existing hosting architecture. Reports use consistent statement snapshots and hash their content. The server retains neither immutable report files nor historical raw snapshots.

## 6. Data quality and reconciliation

Bronze shape and uniqueness checks feed a curated view with one event per source key. The mart requires nonnegative compatible counts and one row per date. Reconciliation independently groups raw rows and checks counts, distinct populations, event dictionaries and missing or unexpected partitions before publication. The CLI also exposes discrepancy dates and counts. Historical out-of-range occurrences are explicit exclusions. Goal 6 checks still detect skews, shape anomalies, source attribution warnings, and spatial constraints. The synthetic verifier still distinguishes completion-only events and retained completions with no matching current RSVP. These conditions follow the existing coverage policy.

The test fixture demonstrates three distinct browsers over two days with daily counts of 1 and 3. It obtains 33.3% period conversion independently of daily rates of 100% and 0%. It also verifies interval overlap, late arrival, rollback, and idempotency.

## 7. Data Studio

Sign in as an organizer, open **Lista do organizador → Análise do convite → Data Studio**, or visit `/admin/analytics/data`. **Estado dos dados** shows the last source receipt, last publication, pending days and recent job state. Expand a job under **Histórico do pipeline** for duration, boundaries, volume and reconciliation or a sanitized failure. In **Catálogo e linhagem**, select a node in the SVG graph or the labeled select control. The catalog and graph share the model registry. All write operations are available through the CLI and the optional narrow scheduler credential.

## 8. Exports and reports

**Exportações e relatórios** supports daily activity, section engagement, RSVP funnel steps and spatial cells in CSV and JSON. It supports engagement, RSVP conversion, spatial and sticker engagement, and invitation lifecycle reports in JSON. Every generated artifact includes data shape and metric versions, date range, filters, observation time, global checkpoint and content hash. CSV carries identical response-scoped metadata in a header. The [data contracts](data-exports.md) document date limits, error handling, column conventions and import examples.

## 9. Performance

The [performance report](performance-report.md#goal-7-daily-mart) compares the exact Goal 6 overview, the current overview, a curated daily rollup, a persisted daily read, pipeline timings and storage at 1,000, 10,000 and 100,000 synthetic events. The benchmark checks payload equivalence in addition to timing. Local timing is separate from Netlify and Neon deployment latency.

## 10. Verification

The [test suite](testing.md#goal-7-verification) verifies the data contract and UTF-8 CSV, SQL transforms, source-versus-target agreement, equivalence after incremental changes, concurrency, write conflicts, interruption, injected reconciliation and publication failures, retry behavior, and source deletion. Desktop and mobile Chromium exercise preview, downloads, regeneration, authorization and stale states with real PostgreSQL and a simulated Neon Auth service. Production auth and hosting behavior require preview and production rollout verification. Database outage is exercised at the CLI boundary.

Local verification passed TypeScript, ESLint with existing warnings, the production build, 67 unit tests, the PostgreSQL integration suite, the Goal 6 fixture verifier and the three-volume benchmark. The public landing browser suite passed 17 tests and skipped its mobile-only case on desktop. The production-mode browser suite passed 40 scenarios on the first run. A scroll-event timing dependency and a locator shared with Next.js's route announcer accounted for the other four results. The corrected exposure and Studio workflows then passed all 12 repeated desktop and mobile runs against the same production bundle.

## 11. Deployment

The [runbook](operational-runbook.md#authorized-production-rollout) gives the exact migration, initialization, scheduled incremental, historical backfill, status and verification commands. Apply 016 and 017 before deploying the Studio. Preview must be isolated and production rollout requires the appropriate credentials and authorization. The GitHub workflow is prepared for activation, and the cron remains disabled.

## 12. Learning guide

- Follow one event UUID from [the source migration](../../db/006_analytics.sql) into `analytics_event_fact` in [migration 016](../../db/016_analytics_data_platform.sql). Compare schema versions for activity with the deterministic pipeline fixture.
- Inspect `analytics_daily_rollup` and `analytics_daily_differences` in migration 016. Explain why grouping by a browser/session pair differs from counting unique session IDs alone. Compare evidence for a daily distinct count and the window-wide distinct population in [migration 017](../../db/017_analytics_dashboard_models.sql).
- Run `npm run test:db`. Trace the sequence of late insert, timestamp move, delete, backfill and full rebuild in the [pipeline integration test](../../tests/database/analytics-pipeline.mjs). Temporarily edit an expected value in an isolated working copy to see the check fail.
- In development, use `status` and a date-specific `backfill ... --plan` through the [pipeline CLI](../../scripts/analytics-pipeline.mjs). Compare the checkpoint before and after a no-change incremental execution.
- Generate two lifecycle JSON reports for the same fixture. Compare stable content hashes and observation times. Inspect [artifact assembly](../../lib/analytics/studio/artifacts.ts) and [serialization](../../lib/analytics/studio/serialization.ts) to connect JSON rows with the CSV column order and privacy contract.

## 13. Remaining limitations

Daily exports wait for clean publication for their requested dates. Existing dashboards remain usable through the live calculation path when a publication is pending. Long historical activity can exceed retained source coverage. Archived cross-date reports, Parquet, streaming, and arbitrary analytical SQL are outside the implemented scope. The reported benchmark is local and does not measure scheduled workflow, network or cold-start cost. Goal 7 migrations, initialization, deployment, live organizer verification and scheduled activation still require production rollout.

## 14. Goal 8 inputs

The architecture diagrams, run status and lineage views, deterministic source fixtures, recovery tests, reproducible benchmark, aggregate export contract and deployment runbook are available as evidence for a future portfolio case study. Useful demonstration sequences include a late-event refresh, stale export prevention after deletion, side-by-side current and Goal 6 overview agreement, and a report export with reproducibility metadata.
