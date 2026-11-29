# Learning retrospective

Volleyball Party began with a personal reason to build a full-stack application. The host wanted to invite friends to a birthday and give them something enjoyable to explore before the party.

1. **Build the invitation.** A real event called for readable date and venue information, mobile navigation and a simple confirmation flow. The invitation brought React composition, Motion, responsive layout and server-side rendering together in one project.
2. **Make the invitation participatory.** An RSVP gained a database lifecycle with edits, visibility settings and moderation. The shared beach added normalized positioning, pointer and keyboard input, depth, portrait processing and persistence. That exposed the need to keep permissions as consistent as the illustration.
3. **Understand how it is used.** Consent-aware events made it possible to study section exposure, confirmation-list use, funnel steps, repeat visits and spatial activity. SVG and D3 connected report data to interpretable charts and the original map.
4. **Measure correctness and failure.** Stable event IDs made retry safe, and optional attribution had to leave a successful RSVP intact. Deterministic fixtures, quality checks, request outcome logs, and performance reports made correctness easier to examine. Hosted sign-in and freshness provided a separate operational question.
5. **Build reproducible analytical data.** Writing down each dataset's grain clarified which metrics can be added across days. A daily mart introduced incremental invalidation and independent reconciliation. Lineage, metadata and content hashes made exported results easier to interpret and compare.
6. **Make the next event possible.** Schedule, venue and RSVP availability became editable settings. Event identity keeps participation and metrics attached to the right birthday. The active pointer keeps reuse within the same simple invitation.

The project illustrates how metric definitions shape a dashboard, how a transactional boundary shapes failure recovery, and how a useful amount of reuse can come from a small configuration model. Codex assisted development, including implementation and verification work.

## Files to study

| Start here | What to follow |
| --- | --- |
| [RSVP persistence](../lib/rsvp-mutation.ts) and [reliability migration](../db/012_analytics_reliability.sql) | Trace a successful save with an unavailable attribution path. Follow both the transaction and the application's retry boundary. |
| [Browser delivery](../lib/analytics/delivery.ts) and [delivery tests](../tests/analytics-delivery.test.ts) | Follow event IDs across transient failure, retry and consent withdrawal. |
| [Geometry](../lib/beach.ts) and [scene map](../components/analytics/spatial/scene-map.tsx) | Trace a sticker position from image coordinates to an inspectable heatmap cell. |
| [Behavioral funnel builder](../lib/analytics/behavioral/funnels.ts) and [behavior tests](../tests/analytics-behavioral.test.ts) | Compare how repeated, tied, and out-of-order observations affect progression. |
| [Event-scoped analytical SQL](../db/020_event_analytics.sql) and [pipeline integration tests](../tests/database/analytics-pipeline.mjs) | Follow one dirty date through publication, a conflicting write, reconciliation and retry. |
| [Event migration regression](../tests/database/event-migration.mjs) | Trace a populated pre-event database through migration to new-event creation and activation. |

## Exercises with synthetic data

- In a disposable test cluster, follow one fixture browser across two reporting dates. Compare the sum of daily visitor counts with the period total.
- Open the spatial Playwright fixture in a visible browser. Compare a saved location at two viewport widths and check which cell stays constant.
- Run the event settings test with the Playwright inspector. Observe the settings revision, download the calendar, and compare the saved RSVP before and after a fixture-only edit.
- In the Data Studio test, stop after the source deletion and before the next publication. Inspect the daily export response and compare it with the live overview.

## Optional reflection questions

- Which application boundary was hardest to make reliable, and what evidence changed your implementation?
- Which dashboard result required the most careful definition before the visualization made sense?
- Which change saved the most operational work for a future birthday?
