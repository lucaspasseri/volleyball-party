# Analytics roadmap

First-party analytics measure how consenting browsers use the invitation. The application uses the existing Next.js server and PostgreSQL database. Measurements are pseudonymous and describe browsers, sessions and successful RSVP submissions.

RSVP validates submissions in a Neon-authenticated Server Action and saves them through `pesca.save_rsvp` or its consented analytics wrapper. The playground reads saved placements from PostgreSQL, and eligible guests save placements through authenticated operations. The invitation loads aggregate attendance counts up front. Opening the guest list requests the current public names and opt-in avatars from a same-origin, uncached endpoint. The public RSVP and avatar visibility rules also apply when calling the endpoint directly.

## Scope and event definitions

| Goal | Status | Scope |
| --- | --- | --- |
| 1. Analytics infrastructure | Implemented | Consent, identifiers, validated ingestion, session activity, RSVP completion, retention and operator inspection. |
| 2. Guest list interactions and behavior | Implemented | Guest list reveal, section and navigation events, RSVP milestones, and sticker interactions with normalized placement data. |
| 3. Analytics dashboard | Implemented | Organizer-only reports for traffic, section reach, guest list conversion and sticker interactions. |
| 4. Spatial analytics | Implemented | Organizer-only heatmaps, point grids, zone transitions and activity reports by scene version. |
| 5. Behavioral analytics | Implemented | Section engagement, session summaries, ordered funnels, journeys and consenting browser cohorts. |
| 6. Reliability, observability and production readiness | Implemented locally | Bounded replay, verified attribution, quality checks, operational logging, readiness and CI. [Release report](analytics/implementation-report.md) |
| 7. Data engineering and export | Planned | Versioned analytical datasets, reproducible transformations and exports. |
| 8. Portfolio and project consolidation | Planned | Consolidate project evidence, reporting and deployment practices. |

Use `snake_case` names that describe completed actions, typically `<subject>_<past_tense_verb>`. Each event has a versioned contract with a fixed property shape. For a new event or a breaking change, update the TypeScript schemas and PostgreSQL constraints together and keep readers compatible with retained versions.

New activity intervals, revisits, map and calendar clicks, and derived attendance and device coverage are documented in the [behavioral analytics guide](ANALYTICS-BEHAVIORAL.md).

The event envelope uses a semantic `section` where applicable. Invitation section IDs are `inicio`, `quando`, `onde`, `como`, `presenca` and `expectativas`. The URL fragment, translated headings, and button labels are independent of the event definitions.

| Event, version 1 | Producer / section | Trigger, properties and repetition | Metrics and limitations |
| --- | --- | --- | --- |
| `page_viewed` | Browser / — | `{}` once per invitation document at its first visible, opted-in opportunity. Hash navigation and ordinary RSVP revalidation keep the document. | Document views, including reloads and full OAuth returns. Use session or visitor IDs for reach. |
| `session_activity` | Browser / — | `activeSeconds`, integer 1–15. Repeated foreground samples while engagement is recent. | Estimated engaged time. Focus, input sampling and browser suspension affect the estimate. |
| `section_viewed` | Browser / exposed section | `{}` after the section qualifies for exposure. Once per section per session. | First exposure and reach by section. Repeat visits within the session are folded into the first exposure. |
| `navigation_clicked` | Browser / target section | `source` is `brand`, `desktop`, `mobile` `cta` (header RSVP link) or `invitation` (invitation links). Optional `currentSection` is the section crossing the viewport midpoint at activation. Repeats for ordinary primary-button or keyboard activations in the header. | Navigation demand and paths. A click can be followed by a first target exposure in the same session. Earlier exposures, scroll interruption and other navigation paths limit that comparison. |
| `confirmation_list_viewed` | Browser / `presenca` | `{}` after the attendance card qualifies for exposure in any state. Once per session. | Guest list reach. Includes empty and unavailable states. |
| `confirmation_list_revealed` | Browser / `presenca` | `confirmedGuests`, a nonnegative integer from the successful response. Repeats after each intentional opening that successfully loads. | Reveal rate and interest at different attendance counts. The count includes private going responses and excludes companions. A successful reveal can have zero public names. |
| `confirmation_list_hidden` | Browser / `presenca` | `{}` each time the visitor deliberately closes a revealed list. | Open/close cycles. Leaving the page or changing the RSVP can refresh or discard the display outside this event. |
| `confirmation_list_load_failed` | Browser / `presenca` | `{}` for each unsuccessful intentional opening, including invalid responses and timeouts. A canceled request or automatic refresh does not emit this event. | Reveal reliability. Failures are grouped together without HTTP bodies or exception details. |
| `rsvp_section_viewed` | Browser / `presenca` | `{}` once per session after the RSVP section qualifies. Shares the exposure that produces `section_viewed` for `presenca`. | RSVP funnel entry. Combine by event name when querying so this milestone and its general exposure are counted once. |
| `rsvp_started` | Browser / `presenca` | `{}` on the first deliberate RSVP interaction per session. Examples include activating Google sign-in or Edit, interacting with a form control, opening optional fields or attempting to submit. | Flow starts and abandonment. Returning from OAuth, viewing the form and tabbing through it do not initiate a start. |
| `rsvp_submitted` | Browser / `presenca` | `{}` for each form submission sent to the save action, including edits and retries. | Save attempts and retries. Native form validation can stop an attempt before submission. |
| `rsvp_completed` | RSVP Server Action / `presenca` | `{}` on the first successfully recorded consented save for the RSVP in the retained dataset. | Authoritative save conversion. Includes any attendance status and can be a consented edit of a previously unmeasured response. |
| `rsvp_failed` | Browser / `presenca` | `category` is `validation`, `session_expired`, `invite_required`, `rate_limited`, `unavailable`, `network` or `sign_in`. Repeats for rejected save attempts, browser validation and sign-in start failures. | Friction by predefined category. OAuth cancellations or errors on the external provider and ambiguous disconnects can be missing or differ from the server result. |
| `playground_viewed` | Browser / `expectativas` | `scene` after the interactive map viewport qualifies for exposure. Once per session. | Playground reach. Measures the viewport independently of section exposure or image-load success. |
| `sticker_picker_opened` | Browser / `expectativas` | `scene` each time the visitor intentionally opens the album, including read-only browsing. | Picker entry and repeat engagement. The event marks the open action before the lazy-loaded album renders. |
| `sticker_selected` | Browser / `expectativas` | `scene`, `stickerId` and `collectionId` each time the visitor applies a picker choice to a draft. | Sticker popularity and selection-to-save journeys. Previewing and restoring an existing sticker do not count by themselves. |
| `sticker_placed` | Browser, after a successful server save / `expectativas` | `scene`, `stickerId`, `collectionId`, optional `placementId` and normalized `x`, `y`. Repeats on new placements and saved sticker replacements. | Saved sticker popularity and initial locations. A replacement can also reposition the placement. Unchanged resaves and restored database rows produce no placement event. |
| `sticker_repositioned` | Browser, after a successful server save / `expectativas` | Same properties as `sticker_placed`, plus normalized `previousX`, `previousY`. Repeats when saved ground coordinates change. | Movement between saved positions. Draft movements, drag samples and changes below the coordinate precision are excluded. |
| `sticker_removed` | Browser, after successful photo removal or replacement / `expectativas` | `scene`, `stickerId`, `collectionId` and optional `placementId` when the photo operation actually deletes a saved personalized sticker. Repeat removals can occur for different placements. | Personalized sticker removal. RSVP eligibility or visibility changes and organizer moderation can hide stickers without deleting their placements. |

### Exposure and sequence

IntersectionObserver requires half the target height to be onscreen, or half the viewport height for a taller target, across the target's width-equivalent area for at least 600 continuous milliseconds. Target and viewport resizes recompute the threshold. Hidden tabs and opt-out stop the observation timers. Exposure is geometry-based and can include artwork behind a dialog or outside the visitor's attention. The watcher checks on entry, visibility/preference changes and geometry changes. If an inactive session rolls over while the same target remains onscreen, a fresh qualifying observation can require leaving and returning to the target or refocusing a hidden tab.

Session-once browser events use lightweight local storage markers. PostgreSQL also enforces one row for those event names per session and section, including concurrent deliveries with separate event IDs. Use `occurred_at` with the session ID for sequences and treat ties and cross-device/browser traffic as ambiguous. Navigation reach can be estimated using the next matching `section_viewed` when the target had no prior exposure that session. An ordered reveal and RSVP conversion show association in the consenting cohort. They do not establish that the reveal caused the conversion.

### Sticker properties

`scene` is `copacabana-v1` for the current composition. Catalog sticker and collection IDs come from the shared sticker catalog. Personalized stickers use `personalized` for both IDs. No image URLs, photo IDs, poses, crop values or profile details enter analytics. `placementId` is a server-derived, domain-separated UUIDv8 using the existing HMAC key and the saved placement ID. It is stable across updates to that placement, omitted if the key is unavailable and changes after key rotation. The raw placement ID stays outside analytics.

Coordinates describe the rendered ground anchor in the original illustration, with `(0, 0)` at its upper-left and `(1, 1)` at its lower-right. Saved placement centers are converted to their artwork anchor using the same position logic as rendering, then rounded to four decimal places. The coordinates are independent of viewport size, camera scroll, zoom and responsive image resolution. The previous position comes from the database under the same lock as the save. To compare movement or generate heatmaps, group by scene version and use the declared coordinate space.

## Consent, visitors and sessions

The **Privacidade e métricas** control below the invitation gives visitors the choice in Brazilian Portuguese. Collection starts only after **Permitir métricas**. A versioned, host-only cookie remembers the choice for up to 365 days. It is `SameSite=Lax` and marked `Secure` on HTTPS. The cookie contains the choice alone. The server checks it on both ingestion paths. Analytics identifiers confer no access to the application or its data.

After opt-in, the browser generates separate random UUIDv4 values for the visitor and the session with `crypto.randomUUID()`. The shared, origin-scoped `localStorage` record holds the IDs, visitor creation time and last tracked activity timestamp. A visitor ID lasts up to 90 days from creation, measured when tracking next runs. A subsequent activity starts a new session after 30 minutes of inactivity by default. Queued events and the identity attached to a submitted RSVP renew session activity. `NEXT_PUBLIC_ANALYTICS_SESSION_IDLE_MINUTES` sets the inactivity window at build time and accepts whole minutes from 1 to 1440.

Tabs read the shared record on each tracked activity and receive preference updates through storage notifications. An exact simultaneous first visit or rollover can race because browser storage does not provide a transaction across tabs. Private contexts, other browsers and other devices have independent identifiers. Unavailable browser storage or UUID generation disables tracking for that browser.

Activity samples require a visible, focused page. The initial foreground interval and trusted pointer, key, wheel or touch interactions allow up to 60 seconds of engagement before the tab is treated as idle. Sampling occurs every 15 seconds, with a final foreground sample on focus loss or hiding where possible. Hidden time and long suspended gaps are excluded. Reporting unions recorded foreground intervals to avoid double-counting overlapping tabs. Elapsed duration spans the first and last observed events and includes gaps.

Choosing **Não permitir métricas** stops future collection and removes the shared visitor and session IDs and exposure markers. Open tabs discard queued events and try to abort in-flight deliveries. Requests already received with consent may still finish. Previously ingested records age out under retention. A later opt-in generates new IDs. The current document still uses its one page-view allowance.

## Ingestion and storage

- Strict Zod schemas validate envelope fields and event-specific properties. The reusable `trackEvent` function takes a typed name and properties, attaches browser metadata and queues up to 20 events in memory. It batches requests on a short timer and flushes on tab hide with a same-origin `keepalive` request. Transient failures trigger bounded retries with the same IDs. The queue and retry timers stay in memory, and delivery stays independent of invitation interactions. [Event contract](../lib/analytics/events.ts)
- `POST /api/analytics/events` checks the configured `SITE_URL` origin, same-origin fetch metadata when supplied, the consent cookie and JSON content type. It accepts 1–20 browser events within 8 KiB, checks the streamed byte count, and rejects client timestamps over an hour old or more than five minutes ahead. The response reports inserted and duplicate counts, including per-session exposure and start deduplication. Invalid events return `400`, missing consent or invalid origin `403`, body read timeout `408`, oversized bodies `413`, wrong media types `415`, throttling `429`, and database errors `503`.
- PostgreSQL stores `pesca.analytics_events` and a shared ingestion counter. The event UUID is the primary key. Name, visitor, session, occurrence and ingestion timestamps, page path, optional section and version are relational columns. Validated properties use JSONB. The indexes support time filters, per-visitor and per-session sequencing, and retention by server ingestion time. A PostgreSQL fixed-window limit allows 240 valid browser requests per minute across application instances. The singleton counter holds no browser IDs or IP addresses. [Migration 006](../db/006_analytics.sql) and [Migration 008](../db/008_behavioral_analytics.sql)
- The authenticated RSVP action hands a valid consented identity to PostgreSQL alongside the RSVP save. PostgreSQL writes attribution within the save transaction using the existing opaque HMAC-derived ID. Duplicate saves preserve the first retained event. Attribution has its own error-isolated subtransaction. [Delivery and write semantics](analytics/architecture.md)

The dataset includes only the approved event metadata and properties above. The invitation emits `/` as the page path and sends no query strings, fragments or referrer with event requests. Names, emails, form values, account identifiers, RSVP IDs, precise locations and raw IP addresses are excluded. The app uses no fingerprinting or session recordings. Host access logs and database backups have their own retention settings. Operator inspection of raw events requires the direct owner connection. An authenticated organizer can open aggregated reports at `/admin/analytics`. The runtime role can execute the analytics write and reporting functions and has no direct table access.

### Limitations

Both paths are best-effort. Delivery can be lost because of browser shutdown, network or database failures, ad blockers, deployment restarts or the platform's execution limit. If the analytics subtransaction fails, a later opted-in save can record the first retained attribution. An expired analytics row or a rotated HMAC secret permits a later save to count again. Keep the secret stable, separate from auth secrets and out of the browser. Browser events are untrusted telemetry. Origin and cookie checks limit unwanted browser requests, and scripted callers can forge inputs or consume the shared rate budget. Client clocks, concurrent tabs, timer throttling and consent selection bias affect measurement.

## Administrative reporting

Organizers sign in via the invitation and follow **Análise do convite** from **Lista do organizador**, or open `/admin/analytics` directly. The dashboard uses the existing live Neon session and PostgreSQL organizer allowlist. The Next.js server obtains the actor from the verified session, passes it to a parameterized query and returns a private, uncached response. The reporting function checks organizer membership before aggregation. Page rendering delivers aggregates to the chart. The protected health API returns readiness and freshness only.

Migration 009 adds the reporting function and time indexes. The function scans a bounded timestamp range, applies the optional session cohort, and aggregates identities, sequences, event types and local date buckets using a single PostgreSQL statement. Only counts, time buckets, durations and catalog categories leave the data function. The runtime role gets function execution without raw table access. A validated result contract protects the server-to-view boundary. A metrics module computes ratios and a separate module prepares chart data for the SVG renderer.

The **Comportamento no convite** link opens `/admin/analytics/behavioral` for session summaries, ordered funnels, journey flows and segment comparisons. Migration 011 adds the behavioral event updates and protected data source. [Behavioral architecture and metric definitions](ANALYTICS-BEHAVIORAL.md)

The **Análise espacial da praia** link opens `/admin/analytics/spatial` with a heatmap and filters for spatial data. Migration 010 adds the scene geometry, index and protected reporting function. [Spatial architecture and metric definitions](ANALYTICS-SPATIAL.md)

Date, granularity and section filters persist in the URL. Hourly reports handle 23- and 25-hour days in historic daylight saving periods. See the metric dictionary for denominators, sample definitions and coverage limitations. [Reporting migration](../db/009_analytics_reporting.sql) · [Metric dictionary](ANALYTICS-METRICS.md)

## Deployment and operation

1. Set up a development PostgreSQL database or a Neon development branch with the existing `pesca_runtime` grants. Use development database and Auth settings in `.env.local`. Use the disposable Playwright environment for synthetic sign-in when a development Auth instance is unavailable. Run `npm run db:migrate:dev` using the development direct connection in `DEV_ADMIN_DATABASE_URL`, or `node --env-file=.env.dev-admin scripts/migrate.mjs dev` if the connection is stored in that ignored operator file. Keep separate runtime URLs and RSVP analytics secrets in development, previews and production. Set `SITE_URL` to `http://localhost:3000` for the default local server, `https://volleyball-party.paxeri.dev` for production and the exact HTTPS origin of each hosted preview.
2. Generate a stable, distinct `ANALYTICS_RSVP_SECRET` for each environment with `openssl rand -hex 32`. Store the resulting 64 hexadecimal characters as a server runtime variable. The application decodes them into a 32-byte HMAC key. A missing or invalid key skips RSVP completion analytics while browser events and RSVP saves continue. Rotation changes the event ID derived for the same RSVP, so a later consented save can count again while older events remain until retention removes them. Set the optional session inactivity override before building.
3. Apply `npm run db:migrate:production` with the production direct owner URL in `ADMIN_DATABASE_URL` or the ignored `.env.admin` file. The runner checks the Neon target and migration checksums and applies the migrations in a transaction. Apply migrations 007 and 008 before deploying the interactive guest list and behavioral events. Apply migrations through 020 before deploying the event-scoped invitation, dashboards, instrumentation and Data Studio. Use `--baseline` only as described for a legacy untracked installation. [Migration instructions](../README.md#migrations-and-deployment)
4. Deploy the Next.js app. Run the [read-only production smoke check](analytics/production-readiness.md#read-only-smoke-test). Verify synthetic opt-in events, RSVP saves, replays and withdrawal on an isolated preview branch.
5. Schedule daily retention cleanup from a trusted operator runner using `npm run analytics -- production cleanup --apply` with the production owner connection. `ANALYTICS_RETENTION_DAYS` defaults to 90 and accepts whole days from 1 to 3650. The cleanup targets only analytics rows older than the server-ingestion cutoff. Run without `--apply` to preview the count, especially before changing retention. Retention enforcement depends on the operator running this command or scheduling it.

### Inspect development data

With `DEV_ADMIN_DATABASE_URL` set in an operator shell:

```sh
npm run analytics -- dev recent --limit 20
npm run analytics -- dev recent --event session_activity
npm run analytics -- dev counts
npm run analytics -- dev counts --event rsvp_completed
npm run analytics -- dev cleanup
npm run analytics -- dev cleanup --apply
```

`recent` displays event rows and properties, with a maximum of 100 rows per invocation. `counts` groups the retained dataset by event name. For production use `production` and export `ADMIN_DATABASE_URL`. To read that URL from an ignored local env file, run `node --env-file-if-exists=.env.admin scripts/analytics.mjs production counts`. Keep owner credentials in the operator environment.

### Verification

`npm test` covers event and consent validation, session and visitor expiry, exposure thresholds, normalized artwork coordinates and ingestion responses. `npm run test:db` exercises migrations, permissions, event shapes, session deduplication, persistence and retention on disposable PostgreSQL. `npm run test:e2e:rsvp -- analytics.spec.ts` drives representative journeys on desktop and mobile Chromium and reads back the rows from PostgreSQL. It verifies on-demand reveal, a failed reveal and retry, keyboard and reduced-motion behavior, session deduplication, navigation, RSVP, sticker placement and repositioning, and opted-out journeys. The RSVP and playground regression suites cover authentication, editing, public/private visibility, and existing interaction paths.


### Synthetic reporting data

Run `npm run test:e2e:rsvp -- dashboard.spec.ts` against the disposable PostgreSQL and Auth fixtures. The report for November 11–12, 2026 uses deterministic sample events, including repeat visits and reveals, missing steps, RSVP order ties, an abandoned RSVP, sticker operations and midnight boundaries. To explore it in a browser, add `--debug --project desktop -g 'renders the report'` and resume through sign-in to the report. The fixture is loaded only by the test harness on its disposable socket. Production and regular development servers query their own persisted data.

`npm test` verifies metric formulas, missing samples, date filters and chart transformations. `npm run test:db` checks known PostgreSQL results, access grants, duplicate attempts, missing data and local day and hour boundaries. A 40,000-event case checks a five-second local query budget and aggregate payload size. The dashboard Playwright spec verifies anonymous and signed-in guest denial, session revocation, private caching, URL filters, chart interaction, tabular alternatives and mobile layout.

[Architecture](analytics/architecture.md) · [Quality and observability](analytics/data-quality.md) · [Performance](analytics/performance-report.md) · [Runbook](analytics/operational-runbook.md)

See the [data platform](analytics/data-platform.md), [Data Studio and export contract](analytics/data-exports.md) and [pipeline runbook](analytics/operational-runbook.md#data-studio-pipeline) for Goal 7.
