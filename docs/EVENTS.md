# Event configuration and reuse

## Goal 8A migration context

The table records the design inputs behind migrations 018–020.

| Area | Existing dependency | Required change |
| --- | --- | --- |
| Invitation | `lib/event.ts` defined Vôlei do Pesca, age 36, January 7, 2027, 09:00–17:00 in São Paulo, and logistical copy. The hero, footer, map and social artwork repeated the name and location. | Seed one database configuration and derive public labels from it. |
| Location and weather | Praia de Copacabana, Rio de Janeiro, coordinates −22.9711/−43.1822, meeting point and nearby stalls still unwritten. Weather assumed UTC−03 for observations. | Preserve placeholders and derive map and weather requests from the saved location and time zone. |
| Schedule | Calendar grid and ICS exist. The ICS UID used the date. The invitation has no countdown. | Derive schedule displays and keep the ICS UID stable across edits. |
| Guest participation | Profiles and RSVPs were keyed by the Neon subject. Placements and character photos used the same globally unique guest reference. New RSVPs had no scheduling gate. | Scope participation, profiles and dependent assets to an event. Add the RSVP switch and optional deadline. |
| Analytics | Raw events, session exposure uniqueness, reports, behavioral sessions and heatmaps assumed a single invitation. Visitor and session records are reconstructed from facts. Report periods use occurrence time and the São Paulo reporting calendar. | Carry event identity through ingestion, queries and daily facts. Keep the existing reporting calendar and observed instants. |
| Pipeline and exports | Goal 7 used global pipeline runs, a publication checkpoint and a daily change queue. Daily aggregates were keyed by date. Exports are generated on demand, with snapshot metadata in manifests. | Publish and reconcile event/day facts together, keep the global pipeline checkpoint, and include event context in generated exports. |
| Reusable resources | The Copacabana digital scene, its spatial version and zones, original stickers and sticker catalog are application assets. | Reuse them across events. Physical venue edits have no effect on the digital coordinate system. |

Migrations 001–017 provide no second event identifier. All existing event data is therefore associated with the invitation represented by this repository. An operator who has previously repurposed a database must inspect its provenance before applying the migration, since existing rows cannot independently establish a different owner.

## Edit the current invitation

Sign in with the organizer's Google account on the invitation. Open **Lista do organizador → Configurações do evento** at `/admin/event`. Edit the saved fields and choose **Salvar configurações**. This changes the selected environment immediately after saving. The date and time inputs use the selected IANA time zone. When changing venues, update both coordinates or clear them to use a named map destination. Weather lookup requires coordinates.

If the event has RSVPs, the form asks for acknowledgment before changing its schedule or venue. Existing records stay attached to the same UUID. Notify guests directly if needed. They may need to download the calendar file again. Calendar files generated after migration keep the event's UUID-based UID and advance the sequence on save. A file downloaded before migration used a date-based UID and can appear as a second entry on reimport. A revision check prevents an older editing session from overwriting a newer save.

The RSVP switch and optional deadline govern **new responses**. Existing guests can still edit their response and revoke visibility consent. The database enforces the deadline at the exact cutoff instant. The app accepts overnight schedules and rejects ambiguous or nonexistent local times at a clock change.

## Configuration and data ownership

`pesca.events` stores typed event fields and a monotonically increasing revision. The single row in `pesca.active_event` is the public pointer. Its checked boolean primary key allows one pointer, and its foreign key requires an existing event. Normal settings edits can only update the pointed-to row. The owner CLI changes the pointer in a transaction and checks the expected current UUID.

The public server render and metadata use one request-memoized configuration snapshot. New requests read saved settings immediately after commit. Open tabs update when refreshed. Weather responses require the matching event revision, and the upstream weather cache is keyed by location and time zone for up to 30 minutes. Calendar downloads and social images read the current configuration on demand. External calendar apps and social platforms control their own copies. A missing or invalid active configuration renders an unavailable invitation. Development, preview, and production use their own database connections. [Open-Meteo forecast API](https://open-meteo.com/en/docs)

```mermaid
flowchart LR
  S[Organizer settings] --> E[(Event configuration)]
  C[Owner CLI] --> A[Active event pointer]
  A --> E
  E --> I[Invitation, metadata, map, calendar and weather]
  I --> R[Event-scoped guest and analytics requests]
  R --> D[(Participation and analytics)]
  D --> P[Reports and daily pipeline]
```

```mermaid
erDiagram
  EVENTS ||--o| ACTIVE_EVENT : selected
  EVENTS ||--o{ GUEST_PROFILES : contains
  GUEST_PROFILES ||--o| RSVPS : event_and_guest
  RSVPS ||--o{ STICKER_PLACEMENTS : event_and_guest
  RSVPS ||--o| CHARACTER_PHOTOS : event_and_guest
  CHARACTER_PHOTOS o|--o{ STICKER_PLACEMENTS : optional_portrait
  EVENTS ||--o{ ANALYTICS_EVENTS : observed_in
  EVENTS ||--o{ ANALYTICS_DIRTY_DAYS : queues
  EVENTS ||--o{ ANALYTICS_DAILY : groups
  ANALYTICS_PIPELINE_RUNS ||--o{ ANALYTICS_DAILY : publishes
```

RSVPs, guest profiles, placements and photos are private participation state. Their composite keys permit the same Neon account to respond independently for each event and keep a photo or placement attached to its own RSVP. The organizer authorization list, optional invitation-code configuration, abuse controls, sticker assets and catalog are shared. The Copacabana artwork and heatmap layout version remain shared across physical venues.

Analytics batches, RSVP submissions, attendance requests and photo and sticker mutations carry the invitation's event UUID. The server compares it with the active pointer and holds a shared pointer lock for writes. Stale requests fail and can resume after refreshing. The browser drops stale analytics batches and renews its analytics identity when the event changes. A browser upgrading from the previous storage format starts a fresh identity on its first consented visit. Each report scopes visitors, sessions, journeys, conversions and spatial counts to one event. Direct runtime reads always use the active event. Operators can select an archived event using the owner connection.

Daily facts and dirty partitions have event-and-day grain. The existing pipeline processes batches of calendar days across events while grouping and reconciling by event and day. Execution history and the publication checkpoint remain global. A pending partition blocks daily exports for the affected event and date range. The pipeline and the existing report filters keep their São Paulo reporting calendar. Changing the scheduled date, venue, or invitation time zone leaves observations, historical metrics, and digital placement coordinates unchanged. New exports record the event UUID, name, schedule, event time zone, revision and generation timestamp. Their reporting time zone is recorded separately. Previously downloaded files keep their original metadata.

Raw analytics retention applies across all events. Deleted observations mark their event/day for rebuilding under the existing pipeline. Keep organizer exports private and apply the existing privacy and deletion procedures to guest information. Activation preserves past records independently of their retention schedule. [RSVP privacy and operations](RSVP.md) · [Analytics data exports](analytics/data-exports.md)

## Initialize a future birthday

1. Use the direct owner connection for the intended environment. Set `DEV_ADMIN_DATABASE_URL` for development or `ADMIN_DATABASE_URL` for production. Each command checks the database target.
2. Write a JSON file using the shape below. The timestamps are local wall times in the named zone. Replace the example with the new event's details. Review the application-wide organizer and optional invitation code separately.
3. Inspect the current UUID, validate the new configuration, and create the inactive event.

   ```sh
   npm run event -- dev status
   npm run event -- dev create ./new-event.json
   npm run event -- dev create ./new-event.json --apply
   ```

4. Copy the new UUID from creation output and the current UUID from status. Preview activation, then explicitly apply it. Activation checks that the new event has empty participation and analytics and that the active UUID still matches.

   ```sh
   npm run event -- dev activate NEW_UUID --from CURRENT_UUID
   npm run event -- dev activate NEW_UUID --from CURRENT_UUID --apply
   npm run event -- dev status
   ```

5. Reload the public invitation and check its calendar, map, RSVP list and organizer analytics. Check pipeline status and reconciliation. The prior event remains queryable by its UUID. Repeat these commands with `production` in place of `dev` only for an authorized production change.

```json
{
  "name": "Vôlei de aniversário",
  "organizer_name": "Nome do aniversariante",
  "age": 37,
  "starts_at": "2028-04-15T09:00",
  "ends_at": "2028-04-15T17:00",
  "timezone": "America/Sao_Paulo",
  "location_name": "Nome da praia",
  "city": "Cidade",
  "meeting_point": null,
  "nearby_reference": null,
  "latitude": null,
  "longitude": null,
  "welcome_message": "Vamos comemorar juntos na praia.",
  "court_count": 0,
  "shade_message": "Traga água para o dia.",
  "bring_message": "Leve protetor solar.",
  "rsvp_enabled": true,
  "rsvp_deadline": null
}
```

Find earlier events via `npm run event -- dev status`. To inspect an archived event's raw counts, use `npm run analytics -- dev counts --event-id EVENT_UUID`. The active event is the default for `counts` and `recent`. The `cleanup` command intentionally applies retention across all events. For protected historical daily exports, use the owner connection with the same secured reporting functions. The first argument is a verified organizer subject, and the following dates are the desired analytics interval.

```sql
begin read only;
select set_config('pesca.event_id', 'EVENT_UUID', true);
select pesca.analytics_daily_export('ORGANIZER_SUBJECT', '2026-11-11', '2026-11-12');
commit;
```

The export returns publication status, event metadata and the scoped rows. Run the existing incremental pipeline if the requested interval is pending. Use `pesca.analytics_report`, `pesca.analytics_behavioral_source_v2`, or `pesca.analytics_spatial_report` within the same owner scope for the corresponding datasets. Historical access uses the owner connection.

## Migration and deployment

- Run `npm run db:migrate:dev` with the direct dev owner URL, then verify the public invitation and linked settings. Migrations 018–020 seed the current birthday, preserve the existing identifiers and timestamps, and validate the new foreign keys and uniqueness rules. Existing daily publications and dirty partitions are associated with the seeded event in place. The disposable migration regression compares populated 017 data and reports before and after migration.
- Before production, review the backup or branch restore point and compare counts and reconciliation on an isolated copy. An authorized operator applies `npm run db:migrate:production` **before** deploying the new application. Use the existing runtime database URL and Neon Auth configuration. Finish the rollout before editing or switching the active event.
- After deploying, reload the invitation and organizer reports, confirm RSVP and placement counts against the pre-migration snapshot, and run `npm run analytics:pipeline -- production status` and `npm run analytics:pipeline -- production reconcile`. If retained changes are pending, run the normal incremental job. Existing published aggregates are preserved in place. The migration validates constraints and creates indexes while holding table locks, so time deployment for a low-traffic period.
- For local verification, run `npm test`, `npm run test:db`, `npm run analytics:fixtures`, `npm run test:e2e`, and `npm run test:e2e:rsvp`. The database and browser suites use synthetic guests and temporary PostgreSQL clusters. [Existing operational runbook](analytics/operational-runbook.md)
