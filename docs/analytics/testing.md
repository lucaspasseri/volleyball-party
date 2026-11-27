# Analytics test strategy

```sh
npm ci
npm run typecheck
npm run lint
npm test
npm run test:db
npm run analytics:fixtures
npm run build
npx playwright install chromium
npm run test:e2e
PLAYWRIGHT_RSVP_PRODUCTION=1 npm run test:e2e:rsvp
```

The PostgreSQL harness requires `initdb`, `pg_ctl` and `psql` on the path. It initializes a disposable cluster with a private socket and distinct owner, runtime and untrusted roles. It overrides inherited connection strings for test children, runs the numbered migrations and removes the cluster afterward. SQL fixture tests use rollbacks where practical. Browser tests use the same disposable database and a test-only Neon Auth upstream. The production-mode browser suite uses the local build and its own local credentials.

The fixed behavioral test models ten browsers, fourteen sessions, eight reaches, six starts, six submits and four saved responses. The raw closed-funnel expectations are 40% overall, 80% reach, 75% start among those reached and about 66.67% completion among starts. Repeated steps, delayed receipt and a timestamp tie do not change the expected results. The behavioral dashboard suppresses small groups. Tests assert both the internal counts and the published suppression. The SQL overview and spatial fixtures use independent expectations for São Paulo date filters, deduplication and cell totals. `npm run analytics:fixtures` loads those fixtures, shifts dates into the quality window and runs the read-only checks before destroying the cluster.

Tests cover invalid requests, privacy-safe telemetry, HTTP status and retry timing, PostgreSQL concurrency and rollback, consent and withdrawal, real RSVP persistence, private reports, sparse and empty charts, normalized spatial positions, and viewport behavior in desktop and mobile Chromium. End-to-end checks assert resulting values and observe requests. Screenshot artifacts supplement data assertions.

The CI workflow runs these checks and the production build. TypeScript 7 remains the `tsc` executable. ESLint uses TypeScript’s side-by-side TypeScript 6 compatibility package. Existing intentionally full page navigations and organizer JSX lint issues are warnings, and new ESLint errors fail CI. [TypeScript 7 side-by-side setup](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/#running-side-by-side-with-typescript-60)

Netlify cold starts, Neon network latency, and delivery during browser or process termination require deployment observations. PostgreSQL and Chromium runs verify local behavior and the simulated auth boundary.

## Goal 7 verification

```sh
npm run test:db
npm run analytics:benchmark
npm run test:e2e:rsvp -- studio.spec.ts
```

The PostgreSQL suite compares full and incremental content after late delivery, duplicate IDs, historical moves, source deletions and truncated sources. It exercises an actual repeatable-read write conflict, a serialization retry, an uncommitted connection closing, competing advisory locks, injected validation and publication errors, role grants, a failed database connection and read-only reconciliation with discrepancy dates. It compares the current overview with the exact Goal 6 definition under the same source state and tests period uniqueness, interval overlap and conversion denominators independently.

Browser workflows exercise live organizer authorization, session revocation, lineage selection, pipeline history, invalid parameters, daily preview and download, deterministic report content, stale data after deletion and 320px layout. The unit tests cover format escaping, unsupported combinations, states and content hashing. See the [performance report](performance-report.md#goal-7-daily-mart) for the synthetic environment and results.
