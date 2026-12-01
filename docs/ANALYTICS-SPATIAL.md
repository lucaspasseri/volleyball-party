# Spatial analytics for the Sticker Playground

Organizers can open **Análise espacial da praia** from **Análise do convite**, or visit `/admin/analytics/spatial` after signing in through the invitation. The report starts with the last seven São Paulo calendar days and accepts up to 366 inclusive days. Date, interaction, collection, sticker, destination zone and scene are URL filters. The map's viewing mode, layer and smoothing are local controls. **Limpar filtros** restores the default date range, filters and map view.

The report reads received analytics events when the page queries PostgreSQL. **Atualizar dados** repeats the current query and preserves the open map controls. The query time is shown in São Paulo time and refers to the query itself. Browser delivery can still be pending when the query completes. During refresh the dashboard labels the previous result, and a failed query offers **Tentar novamente**. The invitation playground displays the current saved placements visible to the viewer.

## Data flow

```mermaid
flowchart LR
  P[Sticker Playground] --> A[Authenticated save or photo operation]
  A -->|Successful save metadata| P
  P -->|Opted-in browser batch| I[Existing analytics ingestion]
  I --> E[(Analytics events)]
  O[Verified organizer session] --> R[Next.js spatial report]
  R --> S[PostgreSQL spatial report function]
  E --> S
  Z[(Versioned scene polygons)] --> S
  S -->|Thresholded aggregates and grid| R
  R --> M[React and D3 SVG dashboard]
```

Migration 010 adds `pesca.analytics_spatial_zones`, a partial index on event scene and occurrence time, and the organizer-checked `pesca.analytics_spatial_report` function. Next.js uses the live Neon session subject and parameterized PostgreSQL arguments. The route returns private, uncached pages. The runtime role can execute the report function and has restricted access to the underlying tables and geometry helper. The function groups by scene, then applies São Paulo date boundaries and the active dimensions. A validated TypeScript contract limits the fields and array sizes delivered to the React components. [Migration 010](../db/010_spatial_analytics.sql)

### Events and coordinates

The spatial report reads version-1 event contracts and can use previously retained records for the active invitation event. `playground_viewed` supports reach in the invitation report. The spatial report uses these four interaction types. [Full event dictionary and consent rules](ANALYTICS.md#scope-and-event-definitions)

| Event | Counted when | Spatial data |
| --- | --- | --- |
| `sticker_selected` | A picker choice is applied to a draft. | Scene, sticker and collection. |
| `sticker_placed` | A new sticker or a replacement is saved successfully. | Destination anchor and optional opaque placement key. |
| `sticker_repositioned` | A successful save changes the anchor after four-decimal rounding. A save that changes both the sticker and its position can contribute to both operation counts. | Previous and destination anchors, plus the opaque placement key when available. |
| `sticker_removed` | A photo deletion or replacement deletes a saved personalized sticker. | Scene and optional opaque placement key. Removal has no destination coordinate. |

Sticker saves succeed independently of metrics consent. With consent, the browser queues an event after a successful save. Ingestion validates the consent cookie, payload and active invitation event, deduplicates event IDs and applies the existing rate limit. Each event carries a timestamp and pseudonymous visitor and session IDs. The optional placement key links observations of the same placement and is derived with `ANALYTICS_RSVP_SECRET`. A failed save or abandoned draft contributes no placement or repositioning. The spatial report has no device filter.

The `copacabana-v1` coordinate system spans the full 1536 × 1024 artwork. The upper-left is `(0, 0)`, the lower-right is `(1, 1)`, and both endpoints are inclusive. The playground converts viewport pointer input through the uncropped scene element's rectangle, which already includes camera panning, scaling and scroll offsets. Persistence stores a normalized center using the existing sticker convention. Analytics and rendering derive the same ground anchor with `feet()`. Responsive image files display the same composition. In the report, the SVG image and projected points share a single viewBox, so they scale together.

The migration seeds one geometry registry for classification and display. It defines two volleyball courts, the gazebo, coolers, benches, chairs, promenade, ocean, shoreline and open sand. Polygon edges count as inside. The first match wins. Priority runs from coolers and gazebo through courts, benches, chairs, promenade, ocean, shoreline and open sand. The SQL helper assigns the remaining coordinates to **Outras áreas**. Broad sand and shoreline shapes can overlap landmarks. Movement arrows use representative artwork points for each zone.

If the artwork, anchor convention or zone boundaries change, issue a new scene ID. Keep the earlier image and polygon definitions available for the retention window. Register the new scene in the asset registry and dashboard filters, seed its geometry in a new migration, and update both browser and SQL ingestion validation to accept retained scene versions. The query requires one scene per request. [Scene artwork](../lib/beach-art.ts) · [Public playground geometry](../lib/beach.ts)

## Metric definitions

| Metric | Calculation |
| --- | --- |
| Participants and participating sessions | Distinct consenting visitor IDs and session IDs with at least one matching selection, placement, move or removal. A visitor can have multiple sessions. A playground exposure alone contributes to reach in the invitation report. |
| Placements, moves, selections and removals | Count of matching events of each type. A destination zone filter restricts the cohort to position-bearing placements and moves. |
| Average per participating session | Matching events divided by distinct participating sessions in the active cohort. Placement and move cards use the same denominator for their own event type. |
| Sticker and collection popularity | All matching interaction events grouped by sticker or collection. Personalized choices share one catalog category. Ties use catalog IDs. |
| Zone distribution and most active zone | Placement anchors and move destinations are classified separately. The overview ranks zones by the sum of visible placement and arrival counts, with ties following zone priority. |
| Zone transitions | One directed origin/destination pair per repositioning, including moves inside one zone. Destination filters apply to the arrival. Arrows show up to eight cross-zone routes ranked by frequency. |
| Activity over time | Matching event counts by calendar day and event type. Combine date and destination-zone filters to examine how activity shifted across the scene. Unavailable days appear as gaps. |

### Map datasets

- **Colocações no período** uses the destinations of successful placement events, including replacements.
- **Destinos de reposicionamentos** uses the committed destination of every matching move. The movement view uses the previous anchor and destination to count zone pairs.
- **Últimas posições observadas** uses the most recent matching-period observation for each visitor and opaque placement key in the selected scene. Position, sticker and event filters apply after the observation is selected. A recorded removal excludes that key. Timestamp ties prioritize removal, then repositioning, then placement. Keys absent from analytics and observations outside the range are excluded. The snapshot depends on best-effort browser delivery, consistent clocks and stable keys. The same placement can have separate observations after an identity or secret rotation.
- **Current persisted playground state** belongs to the operational playground. The report reads analytics events and versioned geometry exclusively. RSVP visibility, subsequent saves outside the period or moderation may change who appears on the public beach.

The heatmap uses the cell center and count as weighted observations for `d3-contour` kernel density estimation. The smoothing slider adjusts bandwidth in artwork pixels. `d3-geo` converts planar contours to SVG paths, and `d3-scale` sizes points and arrows and maps contour intensity to color. The heat scale is relative to the active result and smoothing level. Contours estimate local concentration from cell centers. Cells aggregate recorded actions. Contours represent a smoothed estimate across the artwork. Compare counts in the zone tables for comparisons across filters. The points view shows one weighted point per displayed grid cell. Inspect a point, arrow or zone by pointer or keyboard. The zone and popularity tables provide links to filter the report.

## Privacy and performance

The cohort and every displayed count by event type, day, map cell, sticker, collection, zone or transition require at least three distinct consenting visitors. One successful placement therefore appears on the playground while its map cell remains hidden. Even a report with visible totals can have hidden cells if visitors placed stickers in separate regions. Empty and smaller cohorts render the same message. Group thresholds limit direct disclosure of sparse activity. Repeated queries can still let an authorized organizer infer some differences between overlapping aggregates.

The report sends counts, catalog categories, zone polygons, days and positions quantized to a 24 × 16 grid, along with the report query time. PostgreSQL assigns cells and applies the threshold before transmitting aggregates. Heat and point layers show the same released cells. Arrows summarize zone-to-zone totals. Visitor and session IDs, placement keys, individual event timestamps, names, account data and raw coordinates stay server-side. The grid, date span, catalog and zone count bound response size. The event scan is bounded by the active event, scene and time range. Migrations 010 and 020 provide scene/time and event/time indexes. The disposable database suite exercises a 40,000-event report under a five-second statement timeout.

Consent, withdrawal and retention policies are shared with the rest of invitation analytics. Browser events are best-effort and the consenting population can differ from all guests. [Consent and operation](ANALYTICS.md#consent-visitors-and-sessions)

## Run and demonstrate locally

1. Apply `npm run db:migrate:dev` with the usual development owner connection, and run `npm run dev` with the development runtime `DATABASE_URL` and Neon Auth settings. Sign in with an organizer account and open `/admin/analytics/spatial`.
2. For a populated demo, run `npm run test:e2e:rsvp -- spatial.spec.ts`. The mock Auth server accepts fixture requests only with the disposable harness's local database target. The SQL fixture creates 72 synthetic visitors, 78 sessions and 216 interactions from November 11–16, 2026. Activity clusters around both courts, the coolers and the gazebo. The fixture runs from the test harness and is absent from the migration and normal app startup. [Fixture](../tests/fixtures/analytics-spatial.sql)
3. To explore the sample in a visible browser, run `npm run test:e2e:rsvp -- spatial.spec.ts --debug --project desktop -g "explores heat"`. In the Playwright inspector, step through sign-in and stop after navigation to the report. Try the smoothing slider, switch to **Movimentos**, select **Zonas**, and click the coolers to cross-filter the dashboard. Repeat without `--debug` to generate desktop and mobile screenshots at `test-results-rsvp/**/spatial-heatmap.png`.

The same test checks the breadcrumb alignment and captures the report header. [Desktop](screenshots/speech-bubbles/breadcrumb-desktop.webp) · [Mobile](screenshots/speech-bubbles/breadcrumb-mobile.webp)
4. The map and refresh controls use the existing schema and environment variables. For a new environment, follow the repository's migration and deployment steps. [Deployment guide](operations.md#migrations-and-deployment)

Run `npm run test:e2e:rsvp -- spatial-placement.spec.ts` to save three browser placements in one cell, verify their rendered heat contours against the expected cell, and move them to another cell at the scene edge. `npm run test:db` also checks exact cells before and after a recorded removal, including São Paulo date boundaries.

A geometry change that moves physical features in the normalized artwork requires a new scene identifier. Compare maps within a compatible scene. Viewport resizing, responsive image resolution and changes to the camera alone keep the same coordinate space.
