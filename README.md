# Vôlei do Pesca — Volleyball Party

Volleyball Party is a personal full-stack application I built to invite friends to my birthday. An interactive invitation with RSVP and a shared sticker playground became a place to practice software engineering, analytics, data visualization, and data engineering.

**[Live invitation](https://volleyball-party.paxeri.dev/)** · [Run locally](#local-development) · [Technical documentation](#documentation)

The live site serves a real birthday invitation in Brazilian Portuguese. The examples below use fictional guests and synthetic activity. Use the local test environment to try RSVP, organizer tools, or analytics.

![Vôlei do Pesca invitation with the illustrated volleyball court](docs/media/invitation.webp)

## Invitation and guest experience

Guests can check the schedule and venue, download a calendar entry, get directions, and see the weather. They sign in with Google to RSVP, add companions, and leave a private note. Sharing a first name or Google picture in the confirmation list requires consent. Confirmed guests can select or personalize a sticker and save a place on the shared Copacabana artwork. The scene supports touch, keyboard positioning, and zoom.

![Illustrated Copacabana playground with fictional guests placed around the beach](docs/media/populated.webp)

[Mobile invitation](docs/media/mobile-invitation.webp) · [RSVP recording](docs/media/rsvp.gif) · [Sticker placement recording](docs/media/placement.gif)

## Analytics and data engineering

Organizer-only reports show engagement, RSVP funnels, browsing journeys, and interactive heatmaps. Analytics starts after opt-in and measures observed pseudonymous browsers and sessions. The overview also reports saved RSVPs separately.

PostgreSQL projects the event log into queryable facts. A pipeline rebuilds changed event/day partitions, checks them against source records, and publishes the daily dataset in one transaction. Data Studio shows lineage, freshness and run history, and serves CSV and JSON exports with reproducibility metadata.

![Organizer analytics dashboard with synthetic engagement and RSVP metrics](docs/media/analytics-dashboard.webp)

[Spatial heatmap](docs/media/spatial-heatmap.webp) · [Data Studio lineage](docs/media/data-lineage.webp) · [Demonstration details and capture commands](docs/media/README.md)

## How it works

```mermaid
flowchart LR
  Guest[Invitation in the browser] --> App[Next.js server]
  Guest -->|Opted-in activity| Intake[Analytics ingestion]
  App -->|Event settings and RSVP| DB[(Neon PostgreSQL)]
  Intake -->|Validated observations| DB
  DB -->|Changed event days| Pipeline[SQL transformations and reconciliation]
  Pipeline -->|Publish daily facts| DB
  DB -->|Protected queries| Organizer[Organizer dashboards and exports]
```

| Responsibility | Technologies |
| --- | --- |
| Invitation and server | Next.js App Router and React split server-rendered information from interactive forms and the beach. TypeScript and Zod define and validate data at application boundaries. |
| Visuals | Motion animates the invitation. SVG, D3 scales, and density contours connect chart interaction to the data and beach artwork. |
| Accounts and data | Neon Auth handles Google sign-in. PostgreSQL and `pg` support transactional participation, access-controlled reporting, and SQL processing in one database. |
| Verification and hosting | The Node test runner, disposable PostgreSQL, and Playwright cover calculation, persistence, and browser behavior. GitHub Actions runs verification. Netlify hosts the invitation. |

### Engineering highlights

- **Retryable ingestion and RSVP attribution.** Replayed batches keep their event IDs. PostgreSQL deduplicates them, and the RSVP transaction isolates optional attribution errors so a failed analytics write can leave a valid RSVP intact. [Analytics lifecycle](docs/analytics/architecture.md)
- **A map shared across screen sizes.** The playground converts positions to fractions of the source artwork. Analytics reuses ground anchors so the same saved location maps to the same chart region after a zoom or resize. [Spatial analytics](docs/ANALYTICS-SPATIAL.md)
- **Correct totals across time.** Daily buckets speed up eligible reads. Period visitor and conversion metrics still use their source populations because a browser appearing on two days can represent one period visitor. [Analytical models](docs/analytics/data-platform.md#additivity)
- **A production regression fixed at the source.** Function-scoped PostgreSQL planning and JIT settings resolved a PostgreSQL 16 report timeout while retaining the five-second regression budget. [Performance investigation](docs/analytics/performance-report.md)
- **Event identity that survives edits.** A stable UUID links RSVPs, photos, placements and analytics to an event while its schedule and venue can change. A future event can use the same invitation codebase with its own records. [Event configuration and reuse](docs/EVENTS.md)

## Local development

Use Node.js 22 and npm. Set up a development database and fill in `.env.local` before starting the server.

```sh
npm ci
test -e .env.local || cp .env.example .env.local
# After creating the runtime role and setting DEV_ADMIN_DATABASE_URL:
npm run db:migrate:dev
npm run dev
```

Open [localhost:3000](http://localhost:3000), or the exact origin in `SITE_URL`. Migrations initialize the invitation settings. Playwright supplies fictional guests and a local Auth fixture. Run `npm test` for unit tests. The [operations guide](docs/operations.md#local-setup) covers database and sign-in setup, and the [testing guide](docs/analytics/testing.md) lists the disposable database and browser commands.

## Documentation

| Topic | Guide |
| --- | --- |
| Application and database boundaries | [Architecture](docs/architecture.md) · [RSVP](docs/RSVP.md) · [Playground](docs/PRAIA.md) |
| Collection and metric definitions | [Analytics lifecycle](docs/analytics/architecture.md) · [Event contracts](docs/ANALYTICS.md) · [Metric dictionary](docs/ANALYTICS-METRICS.md) |
| Analytical processing and reporting | [Data platform](docs/analytics/data-platform.md) · [Data quality](docs/analytics/data-quality.md) · [Exports](docs/analytics/data-exports.md) |
| Testing and operation | [Database administration](docs/operations.md#remove-application-test-data) · [Testing](docs/analytics/testing.md) · [Operations and deployment](docs/operations.md) · [Analytics runbook](docs/analytics/operational-runbook.md) |
| Configuration and reuse | [Event settings and future birthdays](docs/EVENTS.md) |
| Decisions and learning | [Engineering decisions](docs/engineering-decisions.md) · [Learning retrospective](docs/learning-retrospective.md) · [Consolidation and verification](docs/consolidation.md) |

## Why I built it

The birthday gave me a concrete reason to build something enjoyable and usable for friends. The project also gave me room to study full-stack development, responsive interaction, relational modeling, analytical correctness, production reliability, test-driven development, and maintenance. Development included AI assistance from Codex.
