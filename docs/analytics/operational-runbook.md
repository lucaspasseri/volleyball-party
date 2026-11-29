# Analytics operational runbook

Start with the protected **Estado das métricas** dashboard link and Netlify logs. Capture the UTC time, environment, operation and `X-Request-Id` when available. Use the count-only `npm run analytics:verify -- dev` in development and the production read-only command in the [readiness guide](production-readiness.md). Keep raw event IDs, cookies, credentials and guest data out of tickets.

| Symptom | Potential causes and diagnosis | Remediation and verification |
| --- | --- | --- |
| Events missing | Inspect the cookie choice, request outcome, and clock. Compare `lastPersistedAt` with `occurred_at`, date filters and the chart's zero or suppressed state. | Fix origin, consent or clock in the affected environment. Verify a single opted-in preview interaction appears in the expected São Paulo bucket. |
| Unexpected RSVP conversion | Compare attributed completion events, browser-eligible visitors, the closed funnel and current RSVP records. Inspect `analytics.rsvp` outcomes, coverage warnings, dates and key rotation history. | Restore the configured stable key or correct the cohort. Reproduce with one preview save and edit. Verify one retained event and stable counts on replay. |
| Duplicate counts rising | Compare HTTP 200 `duplicates`, batch delays and prior 429 or 503 rates. Check Netlify deadlines and PostgreSQL connectivity. | Recover transient availability or adjust a demonstrated platform deadline. Confirm synthetic replays keep event counts constant. |
| Ingestion failing | Inspect `X-Request-Id` and status. Review the known origin, 8 KiB cap, contract version, global 240-per-minute limit and database error classification. | Fix the deployed configuration, contract mismatch or abusive traffic on the affected path. Verify a valid preview request succeeds and a denied or oversized request still fails. |
| Database unavailable | Check Neon branch status and the pooled runtime connection, then compare readiness and error classes with an availability-only invitation request. | Restore branch connectivity or permissions. Verify a protected readiness probe and normal preview RSVP save. Avoid broadening database role grants. |
| Reports slow | Compare report logs by type and check range, workload and thresholds. Run `npm run analytics:benchmark` on isolated PostgreSQL and inspect date predicate plans. | Narrow the date range or apply a measured fix. Re-run the same benchmark and compare representative report values before deploying. |
| Heatmap coordinates wrong | Check the scene ID, source art bounds, stored versus displayed position and whether the layer shows placements, moves or latest observations. | Reproduce at viewport extremes in the preview. Verify cell and zone counts at known points. Version incompatible geometry changes. |
| Report looks stale | Compare latest persisted times, the last accepted request, and report dates. A quiet period can be healthy. | Verify a current preview operation and expected bucket. Use the most recent completed day for stable comparisons. |
| Production configuration missing | Review Netlify deploy context, canonical origin, runtime connection role and the readiness attribution flag. | Update the affected context and redeploy if values are consumed at build time. Repeat protected and signed-out smoke checks. |
| Quality check flags inconsistencies | Read the named check, severity and count. Compare the timestamp, session, shape or RSVP source with synthetic fixtures. | Reproduce on an isolated branch. Review any historical remediation separately and rerun the read-only verifier. Reserve cleanup for authorized retention operations. |

## Data Studio pipeline

Use [Data Studio](data-exports.md) to distinguish a missing first publication, current results, a pending batch and a failed or interrupted job. A quiet source can remain current indefinitely. Pending dates older than one hour are marked delayed. `status` returns recent run records, the latest receipt, the last successful publication and the oldest pending date. Operators can compare run durations and success counts from this record.

The pipeline requires a **direct** connection and checks the database target against the selected environment. Development uses `DEV_ADMIN_DATABASE_URL` or the ignored `.env.dev-admin` file. Production owner operations use `ADMIN_DATABASE_URL` or the ignored `.env.admin` file. `ANALYTICS_PIPELINE_DATABASE_URL` overrides the connection for the command. The deployment app retains its pooled runtime connection.

```sh
npm run db:migrate:dev
npm run analytics:pipeline -- dev full
npm run analytics:pipeline -- dev incremental
npm run analytics:pipeline -- dev status
npm run analytics:pipeline -- dev backfill 2026-11-11 2026-11-17 --plan
npm run analytics:pipeline -- dev backfill 2026-11-11 2026-11-17
npm run analytics:pipeline -- dev reconcile
npm run analytics:verify -- dev
```

Use dates from the incident or reporting window. A backfill plan reads source count and coverage. Backfills use 1–366 inclusive São Paulo dates. The incremental batch defaults to 31 dates per run, configurable with `ANALYTICS_PIPELINE_BATCH_DAYS` from 1 to 366. Repeat incremental runs to drain a larger backlog. One invocation processes one batch. Initial publication requires `full`. Use bounded backfills for known historical correction windows after initialization. All modes emit JSON. Exit 0 indicates success, a plan, a status read or no changes. Exit 1 indicates configuration, access or connectivity failure outside a run. Exit 2 indicates a failed job, failed reconciliation or missing initialization. Exit 3 indicates a busy pipeline or pending reconciliation.

| Observed result | Operator action |
| --- | --- |
| `initialization_required` | Check migrations and run `full` once. |
| No changes | Confirm queue depth is zero. The previous publication remains valid. |
| Pending or stale | Inspect age and range. Run incremental and repeat until caught up. After cleanup, refresh before sending relevant daily exports. |
| Busy or interrupted | Inspect the last run and wait for the direct connection to release its lock. The next lock holder repairs abandoned run records. Retry the original command. |
| Data quality | Inspect the rejected range and reconciliation sample dates. Compare against Goal 6 checks and reproduce on isolated data. Correct source or transformation, then rerun. |
| Publication or database failure | Inspect status from a fresh connection and compare the checkpoint. A lost acknowledgement can leave the client uncertain. The durable run status decides whether the transaction committed. |
| Timeout or contention | Inspect observed volume and database health. Use smaller incremental batches or historical ranges. Three attempts are allowed for serialization, deadlock or lock conflicts. |

The read-only reconcile command compares all daily rows and such counts as excluded source events once pending dates are drained. It emits up to 25 discrepant dates. A full or incremental publication always reconciles its own dates before commit. Pipeline output and Data Studio use sanitized failure categories. Keep credentials and raw database errors in restricted operator channels.

## Authorized production rollout

1. Confirm the canonical Netlify deploy and isolated preview configuration following [production readiness](production-readiness.md). Run the isolated tests and perform organizer smoke tests in preview first.
2. With an authorized direct owner connection, confirm a restore point and apply pending migrations through 020 during a low-traffic window. Migrations 016–017 introduce the mart and its use in the overview. Migrations 018–020 assign retained participation, analytics and publications to the seeded event. Check the schema and counts on a restored copy first. [Event rollout](../EVENTS.md#migration-and-deployment)
3. Check publication status first. Initialize from retained data if no publication exists, then drain pending changes and reconcile. Use a backfill only for a known historical range. A failed migration rolls back as a transaction. For application rollback, check compatibility against the applied migration and active event before switching builds. Restore prior report behavior through a forward migration if required. Keeping unused tables during rollback preserves run history.
4. Deploy the app in Netlify. Inspect overview daily, hourly and section filters, then behavioral and spatial views. As organizer, inspect status, compare equivalent periods and download an allowed CSV and report JSON. Check unauthorized API responses and private cache headers. All fixture writes belong to disposable or preview environments.

```sh
npm run db:migrate:production
npm run analytics:pipeline -- production status
# Only if the first publication is missing:
npm run analytics:pipeline -- production full
# Only for an approved historical repair window:
npm run analytics:pipeline -- production backfill 2026-11-11 2026-11-17 --plan
npm run analytics:pipeline -- production backfill 2026-11-11 2026-11-17
npm run analytics:pipeline -- production incremental
npm run analytics:pipeline -- production status
npm run analytics:pipeline -- production reconcile
node --env-file-if-exists=.env.admin --import tsx scripts/analytics-quality.mjs production
```

### Scheduled processing activation

The [GitHub Actions workflow](../../.github/workflows/analytics-pipeline.yml) is ready for manual dispatch and has a commented hourly schedule at minute 17 UTC. Use a separate protected GitHub environment named `analytics-production` with production secrets restricted to the default branch. GitHub Actions can delay schedules and disables inactive public-repository schedules after 60 days. Netlify scheduled functions have a 30-second execution limit and only schedule on published deploys. The workflow reuses the direct-connection CLI outside the app and caps each job at five minutes. Execution details stay in the protected PostgreSQL history. The workflow log withholds analytical counts. [GitHub scheduling](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule) · [Netlify scheduled functions](https://docs.netlify.com/build/functions/scheduled-functions/)

After authorization, provision an isolated direct PostgreSQL login in the production branch using the operator's normal credential process, then grant only the following privileges, substituting the configured login name.

```sql
grant usage on schema pesca to analytics_scheduler;
grant execute on function pesca.analytics_pipeline_start(uuid,text,date,date),
  pesca.analytics_pipeline_fail(uuid,text), pesca.analytics_publish(uuid,integer)
  to analytics_scheduler;
```

Put its direct URL in the environment secret `ANALYTICS_PIPELINE_DATABASE_URL`. Set the repository variable `ANALYTICS_PIPELINE_ENABLED` to `true` and optionally set `ANALYTICS_PIPELINE_BATCH_DAYS`. Dispatch the workflow against the default branch and confirm status and checkpoint from an owner connection. To start automatic runs, enable the commented schedule on the default branch after confirming runner usage and deployment permissions. Monitor the first scheduled runs and the age of the dirty queue. Clear the enable variable to stop processing jobs. SQL reconciliation, preview verification and schedule activation remain operator steps for a production rollout.
