# Goal 6 engineering report

## 1. Executive summary

Analytics now retries transient browser failures with the original event IDs, records consented RSVP attribution inside the save transaction, exposes protected readiness and freshness, and supports read-only data quality verification. The database continues to deduplicate repeat deliveries across application instances. The reports define their eligible populations explicitly, and the behavioral response is smaller at equivalent analytical inputs. Release verification covered the local application stack and a production build. The production database is current through migration 015. The live application still requires authorized verification.

## 2. Audit findings and disposition

| Priority | Root cause | Disposition |
| --- | --- | --- |
| High | Browser discarded all unsuccessful deliveries | Bounded retry policy, same-body replay, throttling and withdrawal cancellation. In-memory delivery remains best effort. |
| High | RSVP analytics depended on a post-response callback and callable standalone writers | Transactional attributed save, isolated analytics failures and revoked runtime privileges on the old writers. |
| High | Conversions could establish their own browser denominator | Dedicated browser-eligible denominators and tests for completion-only observations. |
| High | Ingestion and report failures had limited diagnostics | Structured logs, request IDs, server-side read deadlines, protected readiness and a read-only verifier. |
| Medium | HTTP and reserialized JSONB had different byte sizes under one cap | Separate bounded caps and a real boundary batch regression. |
| Medium | Overview summed overlapping activity and the behavioral projection repeated event keys | Union activity intervals and decode a compact projection. |
| Medium | Shared rate budget and browser identity races | Concurrency verified and limitations documented. |
| Medium | Missing CI path and limited reproducible quality checks | Restorable synthetic datasets, regression tests and a CI workflow. |
| Low | Historical records can lack newer device and attendance fields | Unknown values remain visible as coverage gaps. |

The [initial audit](reliability-audit.md) covers the original request path, data sources and constraints. The [architecture](architecture.md) traces the lifecycle and its failure boundaries.

## 3. Architecture

Browser telemetry uses a bounded memory queue and an atomic PostgreSQL ingestion statement. Prior definer functions and indexes remain where appropriate. The RSVP save now records its attributed completion within the write transaction and preserves the legacy UUIDv8 HMAC. Report migrations add a denominator to the overview and a separate compact behavioral projection. Published behavioral reports still suppress small groups. Private reports use uncached responses.

## 4. Analytical correctness

The [metric catalog](../ANALYTICS-METRICS.md) distinguishes saved RSVP rows, completion events, conversion among eligible browser IDs and the closed funnel. Completion events require a successful save. A later consented edit may supply the first retained observation. Once attributed, repeat saves and attendance edits preserve the initial outcome. PostgreSQL filters by São Paulo dates and the behavioral reports use strictly increasing timestamps for funnel progression. Journeys can expose stable presentation order without inferring the cause of a timestamp tie. Spatial analytics keeps the versioned scene and uses smoothed, relative intensity over weighted grid cells.

The independent 10-visitor, 14-session fixture produces 10/8/6/6/4 observations through the closed visitor funnel. Overall conversion is 40%, RSVP reach is 80%, start among reached is 75%, and completion among starts is about 66.67%. The dashboard suppresses small subgroups. The fixture tests the internal values and the suppression separately.

## 5. Verification

Unit tests cover transport failures and retry schedules, invalid and oversized payloads, telemetry sanitization, sessionization, metrics, journeys, charts and spatial boundaries. PostgreSQL integration covers migration replay, runtime grants, atomic rollbacks, constraints, concurrent browser and RSVP deduplication, legacy IDs, report values, São Paulo date boundaries and quality-check exit codes. Browser tests exercise consent, withdrawal, a committed request with a lost response, analytics write failures, RSVP and playground behavior, dashboard rendering and organizer-only readiness.

The final local run passed 64 unit tests, PostgreSQL integration and migration replay, synthetic quality verification, type checking and the Next.js production build. ESLint reported 29 warnings and zero errors. The production-build browser suites passed all 52 cases across the 40 core checks and 12 playground and character regressions. The standalone invitation suite passed 17 cases, with one intentional desktop skip for mobile navigation.

Exact commands and environment requirements are in the [test strategy](testing.md). Real managed auth, serverless lifecycle and deployed latency remain outside the local suite.

## 6. Operations

Find `analytics.ingestion`, `analytics.report`, `analytics.rsvp` and `analytics.health` in Netlify’s server logs. The ingestion response correlates with its record through `X-Request-Id`. The dashboard’s **Estado das métricas** link exposes a protected database, report, configuration and freshness probe. The [data quality guide](data-quality.md) defines the JSON output, counts and exit codes. The [runbook](operational-runbook.md) covers investigation and verification after remediation.

## 7. Performance

At 100,000 synthetic events on local PostgreSQL, the behavioral query and transfer fell from 977.47 to 641.76 ms at the warm median. The payload fell from 17.30 MB to 9.40 MB. Correcting the overview’s activity accounting and session grouping raised the 28-day median from 365.54 to 438.03 ms. Ingestion of 20 events stayed at 0.44 ms. The [performance report](performance-report.md) includes smaller workloads, the date predicate execution plans and reproduction commands.

## 8. Security and privacy

The public POST checks consent, exact origin, allowed event properties, payload size and occurrence time. PostgreSQL limits successful ingress across serverless instances. The runtime has function-only access and the server checks the live organizer role on aggregate reads. The browser schema excludes server completions. The stack collects first-party telemetry. Consent withdrawal clears the browser’s queued events and IDs. Historical deletion and retention are operator decisions. The [readiness guide](production-readiness.md#privacy-and-retention) documents the LGPD considerations and separate retention policies.

## 9. Database changes

Migrations 012–015 update ingestion serialization headroom, add transactional RSVP attribution, correct the overview aggregates, add a compact behavioral source and finite timestamp constraint, and expose organizer-only readiness. The migration table and transactional runner preserve history. The rollout retains all existing indexes and historical rows. Review rollout order, locks and rollback implications before deploying. [Migration details](production-readiness.md#database-rollout)

## 10. Commands and rollout

```sh
npm run typecheck
npm run lint
npm test
npm run test:db
npm run analytics:fixtures
npm run analytics:verify -- dev
npm run analytics:benchmark
npm run build
npm run test:e2e
PLAYWRIGHT_RSVP_PRODUCTION=1 npm run test:e2e:rsvp
npm run db:migrate:dev
```

An authorized operator applies `npm run db:migrate:production`, then follows the [production smoke test](production-readiness.md#read-only-smoke-test). An authorized organizer can open `GET /api/analytics/health` from the overview. Production verification uses a separate read-only owner session for the count-only checks.

## 11. Remaining limitations

The deployment returned HTTP 403 to the anonymous probes. Development and production have all 15 migrations recorded with matching checksums. Signed-in readiness, deployed application configuration, freshness and the live Netlify-to-Neon path remain outstanding. Synthetic analytics and RSVP writes ran in disposable local clusters. Local logs can explain accepted and rejected requests that reach the ingestion handler. Their coverage starts at request arrival. The public endpoint uses a global rate budget, which preserves capacity at the database but can deny legitimate traffic if saturated. Browser identity races and multiple devices can split observations. Retention, historical coverage and key rotation affect comparisons.

## 12. Goal 7 prerequisites

Use the documented event versions, delivery limits and metric semantics to design versioned analytical models. Keep ingestion and occurrence watermarks distinct when building derived datasets. Make scheduled transformations idempotent, leave late-arrival backfill explicit, and tie exports and reports to versioned definitions, privacy thresholds and retention rules. Scheduled aggregation and exports belong to Goal 7.
