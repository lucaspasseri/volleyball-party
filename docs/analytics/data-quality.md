# Data quality and observability

Run the count-only verifier with a direct connection scoped to the selected environment. It uses a read-only repeatable-read transaction and returns a JSON report with severity, affected count, duration and investigation instructions per check.

```sh
npm run analytics:verify -- dev
npm run analytics:fixtures
node --env-file-if-exists=.env.admin --import tsx scripts/analytics-quality.mjs production
```

The command checks event types and versions, required fields, finite timestamps, clock skew, spatial validity, activity bounds, session ownership, RSVP coverage, overview conversion and published funnel invariants. Overview and funnel checks sample the last seven completed São Paulo dates. A behavioral check can be skipped when no organizer is configured, there is insufficient publishable data, or the projection reaches a size cap. Matching a completion to a retained RSVP uses the existing HMAC recipe and requires `ANALYTICS_RSVP_SECRET` in the operator environment. The command prints aggregate counts. An RSVP without any attributed completion is valid, including opt-out, prior key changes and browser delivery gaps.

| Exit | Meaning |
| --- | --- |
| 0 | No integrity failures. Warnings and skipped checks can still be present. |
| 1 | Configuration, connection or execution failed. |
| 2 | At least one integrity check failed. |

Rows remain intact. Legacy activity without intervals gets a whole-second estimate and no section attribution. Missing device or attendance is unknown. Finite timestamps are enforced for new writes. The historical check constraint is added with `NOT VALID` so prior rows remain available to audit. Owner-imported clock skew, a completion with no other browser activity, and an unmatched completion are investigation signals.

## Request and operational metrics

Filter the Netlify server or function logs for `analytics.ingestion`, `analytics.report`, `analytics.rsvp` and `analytics.health`. Each record includes its operation, outcome, level, environment, duration and a random request ID. Ingestion and health responses include `X-Request-Id`. SQL failures use a fixed classification. Logs omit event bodies, IDs of visitors and sessions, cookies, RSVP content and database credentials. Netlify provides the log interface and can retain or export records according to the deployed plan. [Netlify monitoring and logs](https://docs.netlify.com/build/server/logs/)

| Metric | Source and aggregation |
| --- | --- |
| Ingestion requests, successes, rejects, rate limits | Count request records by HTTP status and outcome. Divide successful request counts by request counts over the same interval. Track consent or origin denials separately when estimating errors among expected traffic. |
| Inserted and duplicate events | Sum `accepted` and `duplicates` from HTTP 200 records. Duplicate outcomes include idempotent replay and once-per-session suppression. |
| Rejected events | Sum `rejected` for readable batches rejected in full. A null count indicates unavailable size. |
| Database failures | Count unavailable outcomes by database error class. A client can time out after a commit, so HTTP successes and database writes measure different observations. |
| Latency and delivery delay | Group `durationMs`, ingestion `persistenceMs` and report `queryMs` by operation. `maxDeliveryDelayMs` is the maximum signed occurrence-to-receipt delay in a validated batch. It supports a batch-level view of lateness. |
| Freshness and last successful ingestion | The organizer-only health endpoint reads the latest inserted event. The latest accepted request, including a duplicate-only batch, comes from ingestion logs. Inactive periods can have stale data with healthy infrastructure. |

Serverless totals come from collected request records. Recent failures and percentiles require function log coverage for the period of interest. Server log coverage starts when the API receives a request. The operational interface is the **Estado das métricas** link on the overview dashboard. Its `GET /api/analytics/health` response is private and uncached. It distinguishes reachable PostgreSQL, configured ingestion and callable reports. When organizer authorization cannot be verified, the response gives only a generic failure. The public invitation is the HTTP liveness check.

See [incident procedures](operational-runbook.md) and [deployment checks](production-readiness.md).
