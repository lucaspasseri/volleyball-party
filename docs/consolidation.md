# Goal 8B consolidation and verification

The repository now has a short project introduction, a map from the invitation to its storage and reporting code, and operator instructions for the current event and future birthdays. The application remains a personal invitation and engineering learning project. The review covered the App Router entry points, guest and organizer clients, request handlers and server modules, database migrations and grants, event boundaries, analytical queries and pipelines, generated artwork and references, verification fixtures, build and deployment files, environment settings, scripts, dependencies and documentation.

## Audit and disposition

| Classification | Finding and result |
| --- | --- |
| Required fixes | RSVP and analytics CSV paths duplicated their quoting logic and applied different formula protections. Both now use [one serializer](../lib/csv.ts). An RSVP regression covers the full-width prefix. The skip link now focuses its target. Large coral headings and focus rings have stronger contrast on light backgrounds. |
| Required deployment verification | The public invitation and calendar respond. The current local organizer settings and analytics routes returned 404 in anonymous production probes. Confirm the published revision, configuration, and migration history before relying on those tools. |
| Beneficial cleanup | Removed the unused combined analytics event schema and its inferred types. Other module-private declarations no longer expose unused exports. [Database helpers](../lib/db.ts) share transaction cleanup while keeping their existing snapshot, locking and timeout rules. The organizer page keeps error handling around data loading and rendering outside that boundary. The related ESLint exception was removed. |
| Beneficial documentation | Replaced outdated roadmap status and superseded setup instructions with current references. Kept the metric catalog, source and publication definitions, benchmark measurements, historical audits and rollout reports. Added current application architecture, operations, decisions, and a retrospective. |
| Dependencies and scripts | A scratch install from the lockfile and `npm audit` succeeded with zero advisories reported at the time. Installation emitted existing transitive peer warnings for Auth and ESLint integrations. Both TypeScript packages serve installed tooling. Artwork generation scripts remain referenced in the artwork guide. No direct dependency, migration, operational script or runtime asset was found safe and useful to remove. |
| Optional improvements | Revisit Auth and ESLint peer warnings on a routine dependency update. Test additional browser engines if guests encounter a concrete issue. Measure hosted latency separately if dashboard use warrants it. |
| Intentional limitations | Analytics is opt-in and best effort. Reports use a single active event, one reporting calendar and a shared publication checkpoint. A database outage can leave the public invitation unavailable. The event's venue settings are independent of the shared digital beach. |
| Out of scope | New analytics, a generic event platform, additional processing infrastructure and changes to the public design. |

Review focused on live server-derived identity, organizer enforcement at the SQL and request boundaries, runtime versus owner grants, event-scoped writes and reports, no-store responses, upload controls, consent and pseudonymous identifier handling. The checked-in file scan found no matching common private-key, cloud-key or password-bearing database URL patterns. The screenshots use isolated fixtures and were visually reviewed. The scan covered the current tracked contents and the new documentation.

## Verification

### Baseline

Before implementation, type checking, 72 unit tests and the optimized build passed. ESLint reported 30 warnings and zero errors. PostgreSQL startup first hit the shell sandbox and then the host's full shared-memory table. After releasing two unattached entries created by the failed attempts, the disposable database suite and quality fixture passed. The landing browser suite passed 17 cases with one desktop-only exclusion for a mobile menu scenario. The baseline authenticated run passed 60 cases against the available local optimized build.

### Final local checks

| Command | Result |
| --- | --- |
| `npm ci` and `npm audit` | Scratch install passed and npm reported zero vulnerabilities. Transitive peer warnings remain. |
| `npm run typecheck` | Passed. |
| `npm run lint` | Passed with 14 warnings and zero errors. The remaining warnings cover navigation, image optimization, effect dependencies and a PostCSS export style. |
| `npm test` | 72 passed. |
| `npm run test:db` | Passed. Includes migration replay, populated 017→020 migration and future event activation, authorization, retention, analytical transformations, failure recovery, pipeline publication and reconciliation. |
| `npm run analytics:fixtures` | 11 checks passed, one medium warning, zero failures. The warning covers 28 synthetic completion events whose IDs were seeded independently of RSVP records. |
| `npm run analytics:benchmark` | Passed at 1,000, 10,000 and 100,000 synthetic events, including payload-equivalence checks. |
| `npm run build` | Optimized build passed with app database and Auth credentials unset and an isolated output directory. |
| `npm run test:e2e -- --workers=2` | 19 passed. One mobile-only scenario was skipped on desktop. |
| `PLAYWRIGHT_RSVP_PRODUCTION=1 npm run test:e2e:rsvp` | 60 passed on the optimized build before the final contrast-only adjustment. |
| `PLAYWRIGHT_RSVP_PRODUCTION=1 npm run test:e2e:rsvp -- rsvp.spec.ts event-settings.spec.ts dashboard.spec.ts` | 20 passed on the final optimized build. |
| Repository documentation links | 249 local targets and anchors checked. All resolved. |

The browser checks exercise routing and mobile layout, calendar downloads, weather labels and errors via fixtures, directions links, RSVP and guest-list privacy, sticker and portrait interactions, consent withdrawal, organizer authorization, settings and stale requests, dashboards and exports. Focus review covered the skip link, menu and dialog behaviors, form labels and feedback, reduced motion, pointer and touch interaction, chart labels, and keyboard and table alternatives. The representative heading contrast on the warm paper background increased from about 2.4:1 to 3.9:1. The review used Chromium and sampled UI colors.

The 100,000-event local benchmark measured about 465 ms for the current live 28-day overview path, 502 ms for the spatial report, 244 ms for a full daily publication and 7 ms for its incremental batch. The authenticated browser test also checks the fully populated beach's sticker-art transfer against a 2 MiB budget. These are local checks with synthetic workloads and parallel browser activity. Earlier measurements and methodology remain in the [performance report](analytics/performance-report.md).

### Hosted checks on 27 November 2026

- The canonical invitation returned HTTP 200 with the expected title and venue and private, no-store caching. Its calendar returned HTTP 200 and showed 7 January 2027, 09:00–17:00 São Paulo time, at Praia de Copacabana. The meeting point is still a placeholder. [Live invitation](https://volleyball-party.paxeri.dev/) · [Calendar](https://volleyball-party.paxeri.dev/calendario)
- Signed-out GET probes for the settings page, analytics dashboard, and analytics ingestion, health and export routes returned 404. The Netlify alias returned 200 without the redirect configured in this checkout. These observations establish hosted behavior for those requests. Check deploy revision and configuration in Netlify to identify the cause.
- GitHub's `main` still pointed to the earlier invitation consolidation commit. The analytics and event milestones in this checkout were ahead of it. The exact Netlify revision is still an operator check. [GitHub commit](https://github.com/lucaspasseri/volleyball-party/commit/f0636b82965c027c74dfab3280a59fb7f1cdf4ca)
- Hosted organizer sign-in, production migration status, live consented ingestion, publication, and backups remain unverified. All fixture mutations and data quality checks ran on disposable local databases. The [birthday checklist](operations.md#before-sharing-the-invitation) records the outstanding operator work.

## Remaining maintenance

**Before relying on the hosted invitation.** Confirm the current deployment, migrations, real sign-in path, RSVP availability and exact meeting point. Validate organizer reads and publish analytics only after the isolated preview checks. Apply authorized changes through the [deployment procedure](operations.md#migrations-and-deployment).

**As practical needs arise.** Measure hosted cold starts and query latency, revisit browser coverage and dependency peer warnings, and check that retention and scheduling meet the event's needs.

**Acceptable limits.** Opt-in telemetry describes observed browsers. It cannot supply a guest census or a causal measure of conversion. Short-lived browser queues can lose a batch. Historical reports depend on retained source data. The shared artwork and single active invitation keep the system suitable for this project's scale.

The locally verified application meets its original scope. Conclude the planned development roadmap and move to ordinary maintenance and practical use, with the production checklist as the remaining event-readiness work. The [learning guide](learning-retrospective.md#files-to-study) offers code entry points and exercises using synthetic data.
