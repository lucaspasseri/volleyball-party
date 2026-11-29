# Analytical architecture and dataset catalog

The [Goal 7 audit](data-engineering-audit.md) describes the decision to persist one daily mart. Existing [metric definitions](../ANALYTICS-METRICS.md), historical limitations, and organizer access rules continue to apply.

```mermaid
flowchart LR
  API[Consented browser events] --> B[(Accepted analytics events)]
  RSVP[Attributed RSVP save] --> B
  B --> S[Event fact view]
  B --> Q[(Dirty event and day keys)]
  S --> R[Daily rollup]
  B --> C[Independent source reconciliation]
  Q --> R --> P[(Published daily mart)]
  C --> P
  B --> H[Behavioral and spatial projections]
  S --> O[Overview period metrics]
  P --> O
  P --> X[Data Studio CSV and JSON]
  H --> X
  O --> X
```

## Fact grains and keys

| Layer and model | Grain and identity | Measures, dimensions and relationships | Implementation, refresh and checks |
| --- | --- | --- | --- |
| Bronze `analytics_events` | One accepted event per UUID | Browser/session pair, event kind, occurrence and receipt, version, optional section, device and allowlisted properties. A completion event represents the first attributable consented save under the retained stable-key contract. | Existing append-oriented PostgreSQL table. Primary key and partial uniqueness deduplicate delivery. Shape and version constraints protect accepted rows. Owner-controlled corrections and retention are supported. Pseudonymous and restricted. |
| Silver `analytics_event_fact` | One accepted event per source UUID within the supported reporting calendar | Same source keys and instants. São Paulo date plus stable event and section identifiers. V1 activity seconds and v2 intervals remain separate. Sticker and collection IDs preserve their source values. A completion is the `rsvp_completed` subtype. | Owner-only view. No extra storage or scheduled refresh. Direct lineage to Bronze by event ID. Rows outside local dates 2000-01-01 to 9999-12-30 remain available in Bronze for audit and are counted as historical exclusions during reconciliation. |
| Silver behavioral projection and session reconstruction | One browser/session pair per invitation event and eligible query cohort with ordered events | Event order uses occurrence, receipt and ID. Inactivity and observation cutoffs bound session behavior. Returning signals depend on retained prior history. Historical optional attendance, device and section timing retain their missing states. | Existing `analytics_behavioral_source_v2` and TypeScript `sessionize` are evaluated on demand. Source row/interval budgets and query timeout apply. Projection IDs stay on the server. |
| Silver spatial projection | One eligible sticker event per accepted ID and selected layout | Recorded normalized coordinates, optional placement key, versioned region, sticker identifier and collection. Layer semantics use the Goal 6 ordering and geometry. | SQL CTEs in `analytics_spatial_report`. The source shape and scene catalog constrain eligibility. V1 observations missing placement keys can contribute to historical layers. |
| Gold `analytics_daily` | One invitation event and nonempty São Paulo calendar day with a primary key on `(day, event_id)` | Event counts, distinct browsers, distinct pairs of browser/session, distinct browsers interacting with stickers, counts by event kind. `run_id` identifies the processing execution per populated day. | Persisted table with incremental inserts and replacements. Count and grain constraints, independent Bronze comparison and atomic commit. Drives the overview's eligible daily buckets and the published Data Studio export. Empty dates are omitted here. The overview fills zeros on its calendar spine. |
| Gold overview and sections | One requested period and optional session-selection cohort. Section rows have a secondary grain of one section in that cohort. | Period distinct visitors and sessions, interval-unioned active seconds, exposed and engaged sessions, navigation attribution, playground participation and observed conversion populations. | `analytics_report` reads Silver. Daily unfiltered buckets can use the mart. Hourly, section-filtered and dirty-range buckets use event facts. Period totals always use the correct cohort. |
| Gold conversion and behavior | One step per template, reporting period, unit and window. Journeys have one grouped transition per report key. | Ordered reach, step and overall conversion, dropout, sessions eligible for behavioral conversion and protected small cohorts. | Existing TypeScript builders consume the bounded behavioral projection. The selected report emits metrics and aggregate tables only. Existing journeys remain scoped to the behavioral dashboard. |
| Gold spatial cells | One row per scene, layer, cell and requested period | Counts on the versioned 24 by 16 grid and aggregate region and sticker distributions. | Existing SQL spatial mart. A cell brings its three-or-more-distinct-visitor requirement. Latest observation and filters are resolved within the same source query. |

```mermaid
erDiagram
  EVENTS ||--o{ ANALYTICS_EVENTS : contains
  EVENTS ||--o{ ANALYTICS_DIRTY_DAYS : queues
  EVENTS ||--o{ ANALYTICS_DAILY : contains
  ANALYTICS_EVENTS ||--o| ANALYTICS_EVENT_FACT : projects
  REPORTING_DAY ||--o{ ANALYTICS_EVENT_FACT : groups
  EVENT_KIND ||--o{ ANALYTICS_EVENT_FACT : classifies
  BROWSER_SESSION ||--o{ ANALYTICS_EVENT_FACT : observed_in
  REPORTING_DAY ||--o{ ANALYTICS_DAILY : aggregates
  PIPELINE_RUN ||--o{ ANALYTICS_DAILY : publishes
  SCENE_VERSION ||--o{ SPATIAL_CELL : defines
```

The date dimension is a stable key and query-generated spine. Event kinds and invitation sections use stable allowlisted identifiers. Spatial regions use the existing database catalog keyed by scene and region. Sticker and collection keys use existing catalogs. Coarse device is read only when already present. Display labels can change without rekeying historical data. A change to geometry or sticker classification that affects the meaning of an old measurement requires a versioned definition. Current layouts use one version.

The view, reports and mart carry the invitation event UUID. The runtime reports on the active event. The operator can select a historical event with a transaction-local setting and the owner connection. Pipeline coordination and the publication checkpoint span events. [Scope and historical queries](../EVENTS.md#configuration-and-data-ownership) · [Current SQL](../../db/020_event_analytics.sql)

## Additivity

Counts of accepted events can be summed across disjoint dates. Distinct visitors, distinct sessions and distinct playground interactors can recur across days. Period distinct counts must be calculated from eligible facts. Conversion ratios, behavioral percentiles and activity durations must be evaluated on their original populations and intervals. In the PostgreSQL regression fixture, daily unique visitors are 1 and 3, while the two-day unique total is 3. The daily conversion rates are 100% and 0%, while period conversion is 1 of 3 eligible visitors. Overlapping activity samples yield an interval union of five seconds.

### Trace a daily dashboard point

For an unfiltered daily overview, the dashboard's **Visualizações da página** series reads the `page_viewed` count from a clean published bucket when available. If the selected range is pending, it groups facts directly. The owner can trace a point on the disposable overview fixture with this read-only query. Both counts represent observations from the active invitation.

```sql
select
  (select count(*) from pesca.analytics_event_fact
   where event_id = pesca.current_event_id()
     and day = date '2026-11-11' and name = 'page_viewed') as source_count,
  (select (event_counts->>'page_viewed')::integer from pesca.analytics_daily
   where event_id = pesca.current_event_id()
     and day = date '2026-11-11') as mart_count;
```

The fact view retains the raw observation ID, so its rows can be traced to `pesca.analytics_events.id`. A daily export includes the same per-event-kind columns. A missing mart row or event-kind key can yield SQL null in this diagnostic. Confirm publication status before interpreting the values. [Overview fixture](../../tests/fixtures/analytics-report.sql) · [Current overview and publication SQL](../../db/020_event_analytics.sql)

## Processing, lineage and recovery

```mermaid
flowchart TD
  Stock[Retained raw facts] --> Full[Full source projection]
  Delta[Source insert, update, delete or truncate] --> Dirty[Transactional dirty-date keys]
  Dirty --> Batch[Bounded date batch]
  Operator[Operator-supplied date interval] --> Batch
  Full --> Build[Aggregate in repeatable-read transaction]
  Batch --> Build
  Build --> Check{Target matches independent source query}
  Check -->|Pass| Commit[Commit mart, run record, and checkpoint]
  Check -->|Fail| Recovery[Roll back working transaction and classify failure]
  Commit --> Ready[Clean days eligible for reads]
  Recovery --> Retry[Retry bounded concurrency failures or inspect and rerun]
  Retry --> Build
```

The CLI acquires a PostgreSQL session advisory lock on a direct connection and records a durable running row before opening the work transaction. A same-key transaction lock protects SQL entry points and the job record. The work transaction uses repeatable read. It selects dirty dates in date order, or uses a requested backfill range, or rebuilds all retained candidates for a full run. Each date can include several invitation events. Aggregation and independent reconciliation both use event/day grain. Publication, dirty-key removal and the successful run record commit together. Reconciliation compares all measures, including missing or extra partitions. The full pipeline is transactional and limited by the operator statement timeout. Large historical intervals can be processed in separate backfills of up to 366 dates after initialization. [Runbook and on-demand scheduler](operational-runbook.md)

Each source mutation marks both old and new dates when applicable. It records the change in the same transaction as the source. The first mark time tracks waiting age, and subsequent writes to the same date update the row version. A writer that commits first can force a serialization retry when the pipeline consumes the prior version. A writer that commits afterward leaves a dirty key for the next run. Receipt timestamps are displayed as source observations. Processing tracks transactional invalidation keys and the last successful publication UUID. A late event is therefore eligible even if its occurrence time precedes previously processed data.

A clean publication advances the global checkpoint, and populated days reference their own producing job. A no-change run leaves the last publication unchanged. Failed runs preserve the prior transaction. A subsequent lock holder marks abandoned running rows interrupted. Recovery from an unavailable connection can leave an interrupted row for the next coordinator to record. The scheduler can execute incremental runs through three narrowly granted SQL functions. Full runs and explicit backfills use direct owner connections.

Privacy cleanup or correction marks affected dates immediately at source commit. Daily downloads for those dates return pending until recomputation. Dashboards take the live path in the same SQL snapshot, so stale published data is excluded. The pipeline replaces stale aggregates and removes empty partitions. Current RSVP records are read dynamically for existing saved-response metrics. Attributed completion events follow the original first-save metric and are invalidated when the corresponding analytical source event changes. Raw RSVP identities and analytics identities have no exported join key.

## Model evolution

Use a new numbered migration to change SQL, extend the applicable source or output contracts, and update the metric catalog and tests together. Preserve the existing meaning of an event version. Add new nullable fields when older producers can omit them. A change affecting daily content requires a deliberate version change and full rebuild before advertising that version. Version incompatible export column changes. Keep Goal 6 metric identifiers where semantics still match. For a breaking metric change, give it a new definition and indicate the periods for which it can be reconstructed from retained sources. The [exports contract](data-exports.md) defines the report content and hashing guarantees.
