# Analytics metric dictionary

This catalog indexes the metric definitions for all three dashboards. The [behavioral glossary](ANALYTICS-BEHAVIORAL.md#metrics-glossary) covers elapsed session time, active engagement, sections, interactions, closed funnels and journey transitions. The [spatial metric dictionary](ANALYTICS-SPATIAL.md#metric-definitions) covers placement history, move destinations, latest observations, cells, density and zone transitions.

The filters at `/admin/analytics` apply to the complete report. The date range includes both selected calendar dates in `America/Sao_Paulo`. PostgreSQL uses the half-open interval from local midnight on the first date up to local midnight after the last date. Analytics uses `occurred_at`. A session enters the cohort with any retained event in that window, including activity without a page view. The section filter keeps all in-range events from sessions with an in-range `section_viewed` for that section. Saved RSVPs use dates alone.

The default period includes the last seven local days through today. Daily reports support 366 days. Hourly reports support seven days and show UTC offsets in detailed labels to distinguish repeated local hours. Intervals use zero for absent counts. The current day and hour can be incomplete. Each time-series bucket counts its own unique visitors and sessions, so summing them can count a session or visitor more than once. The series control changes only the time-series chart.

## Overview

| Metric | Calculation | Coverage and limitations |
| --- | --- | --- |
| Page views | Count `page_viewed` events. | An observed open or reload can generate a view. Some sessions have only other events. |
| Tracked visitors | Count distinct `visitor_id` values among cohort events. | A consenting browser ID can expire, change or be reset. One person may have multiple IDs. |
| Tracked sessions | Count distinct browser/session ID pairs among cohort events. | Measures sessions with an event in the interval, including sessions started earlier. The browser's default inactivity threshold is 30 minutes. |
| Returning tracked visitors | Count visitors with at least two distinct observed sessions in the cohort. | An earlier session outside the period or section cohort does not contribute. |
| Average active session duration | Reconstruct v1 samples as trailing whole-second intervals, union with observed v2 intervals per session, then floor the total seconds and divide by sessions with a sample. | The panel shows sampled and total sessions. Browser focus, delivery and partial sessions affect the estimate. In-range sample endpoints select the available intervals. A session without samples does not imply zero active time. |
| Tracked RSVP completions | Count `rsvp_completed` events. | The server records at most one completion per RSVP and stable key in the retained data, based on the first successfully attributed consented save. A later edit can be the first observed completion. Event delivery, retention and key changes affect coverage and deduplication. |
| Tracked RSVP conversion | Visitors with a `rsvp_completed` and another browser event in the cohort divided by visitors with a browser event in the cohort. | Both populations count distinct browser IDs. A completion-only browser contributes to the raw completion total. Any saved attendance status qualifies. Edits and changes to not going do not create or reverse a retained completion. |
| Saved RSVPs | Count currently stored RSVP rows whose original `created_at` is in the range. | Covers all attendance statuses and hidden rows regardless of analytics consent. Edits keep the original creation date. Deleted records are absent. This total and tracked completions have different dates and coverage. |
| Guest list reveal rate | Visitors with both `confirmation_list_viewed` and `confirmation_list_revealed` divided by visitors with `confirmation_list_viewed`. | Cohort overlap permits different sessions and either order. A reveal without observed exposure contributes to reveal counts. |
| Playground participation rate | Visitors with both `playground_viewed` and a sticker selection, placement, reposition or removal divided by visitors with `playground_viewed`. | Cohort overlap permits different sessions and either order. Opening the picker alone does not count. An interaction without observed exposure contributes to the interaction counts. |

Counts have no denominator. Rates, durations and comparisons use “—” when the sample or denominator is missing. A displayed zero means zero events observed under that definition. Optional collection, dropped deliveries, consent selection and the rollout of individual event types affect comparisons across periods, particularly dates before behavioral tracking was deployed. Coarse device classification is server metadata. Coverage can be missing in historical records. Browser IDs represent observed consented traffic and can cover only part of the audience.

## Time series and event distribution

Page views, tracked RSVP completions, successful guest list reveals and other named event series count rows in each interval. Visitor and session series count distinct IDs in each interval. Playground engagement counts distinct visitors with a sticker selection, placement, reposition or removal in each interval, including visitors missing a `playground_viewed` event. The event distribution counts all retained rows by event type. Repeated events by the same visitor or session can contribute more than once.

## Sections and navigation

| Metric | Calculation | Coverage and limitations |
| --- | --- | --- |
| Section reach | Distinct sessions with `section_viewed` for the section. Divide by all tracked sessions for the reach share. | Measures the instrumented viewport exposure threshold. Timing, layout and a section already on screen affect delivery. |
| Clicks by destination | Count `navigation_clicked` rows tagged with the target section. Count distinct sessions with those clicks separately. | Clicks express navigation intent. The destination may already be visible, or the visitor may stop before exposure qualifies. |
| Clicks attributed to exposure | For each destination and session, consider clicks strictly before the first observed exposure, plus clicks in sessions with no observed exposure. Attribute the exposure to the single most recent eligible click when its timestamp is unique. Divide attributed clicks by all eligible clicks for that destination. | Uses only the selected window. Clicks at or after the first exposure are excluded. Simultaneous last eligible clicks leave the exposure unattributed. A missing exposure could reflect timing, delivery or the window boundary. |
| Active interaction by section | Count distinct sessions with explicit actions in Presença or Expectativas. The rate divides sessions with both an action and a section exposure by sessions with that exposure. | Presença actions are successful list reveals, RSVP starts, submissions or completions. Expectativas actions are picker opens, sticker selections, placements, repositions or removals. The activities differ by section and both events can occur in either order. The remaining sections have exposure and navigation data. |

## Guest list

| Metric | Calculation | Coverage and limitations |
| --- | --- | --- |
| Exposed and revealed visitors | Distinct visitor IDs for `confirmation_list_viewed` and `confirmation_list_revealed`, respectively. | Successful reveals count even when exposure is missing. |
| Reveal interactions and repeats | Count successful reveal rows. For repeated reveals, sum each visitor's reveals after their first observed reveal in the period. | Repeats can span sessions. Unsuccessful loads are recorded separately. |
| Time to reveal | Mean seconds from exposure to the first eligible reveal per visitor. Pair only within the same session, with exposure strictly earlier. If more than one pair exists, use the earliest eligible reveal. | Only paired visitors contribute. The sample size appears with the estimate. Equal timestamps and missing events leave a pair ineligible. |
| RSVP completions before and after | Compare each tracked completion from a revealing visitor to that visitor's first observed reveal. Count earlier, later and tied events separately. | Events can span sessions. Equal timestamps leave order indeterminate. |
| Conversion by reveal cohort | Visitors with a tracked completion divided by visitors in the respective groups. The reveal group includes every revealer. The comparison group includes exposed visitors with no observed reveal. | Both groups show their sample sizes. The completion can occur at any time in the reporting window. This is an observational comparison affected by selection, sample size and missing telemetry. |

## Stickers playground

| Metric | Calculation | Coverage and limitations |
| --- | --- | --- |
| Playground visitors and interactors | Distinct visitors with `playground_viewed`. Separately, distinct visitors with a selection, placement, reposition or removal. | These samples can differ when an exposure or action is missing. |
| Selections | Count `sticker_selected` events. | Includes selections that did not result in a saved placement. Personalized stickers share one category. |
| Completed placements, repositions and removals | Count `sticker_placed`, `sticker_repositioned` and `sticker_removed` events, respectively. | These are historical operations. One saved sticker can generate multiple events. The current scene is available through the invitation's playground and follows its own visibility rules. |
| Popular stickers and collections | Count selections by sticker and by collection, respectively. Sticker ranking shows up to eight and resolves ties by catalog ID. | Measures selected items under the same filters. Repeat selections contribute to the totals. |
