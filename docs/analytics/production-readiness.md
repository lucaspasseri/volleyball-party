# Netlify and Neon production readiness

| Environment | Database and identity |
| --- | --- |
| Local | Set `SITE_URL` to the exact local origin. Use a development database and matching Neon Auth configuration. |
| Automated tests | The harness supplies a disposable socket, a local auth fixture and a synthetic key. The unauthenticated landing suite and CI build explicitly disable external database and auth access. |
| Deploy previews | Set the exact HTTPS preview origin, an isolated Neon test branch or project, matching auth credentials, and an independent analytics key. Permit synthetic writes only on this isolated environment. |
| Production | Set the canonical HTTPS origin, the pooled runtime URL for the production branch and matching managed auth credentials. Keep the analytics HMAC key stable. |

`DATABASE_URL` is the pooled `pesca_runtime` connection. Keep direct owner URLs `DEV_ADMIN_DATABASE_URL` and `ADMIN_DATABASE_URL` in operator-only configuration. `NEON_AUTH_BASE_URL` includes the auth path. `NEON_AUTH_COOKIE_SECRET` and the 64-hex-character `ANALYTICS_RSVP_SECRET` are server-only. Invalid attribution configuration produces a structured warning after consent. Keep SQL bind-parameter logging disabled because the save contains both RSVP fields and the attribution key. `NEXT_PUBLIC_ANALYTICS_SESSION_IDLE_MINUTES` is the public idle-time setting. Changing it requires a rebuild and changes how historical gaps are interpreted. `ANALYTICS_RETENTION_DAYS` configures the separate owner cleanup command. The pool holds at most five connections per warm instance, with five seconds for acquisition and a ten-second client query deadline. Protected analytics report statements use a read-only transaction and five-second PostgreSQL timeout. [Neon connection pooling](https://neon.com/docs/connect/connection-pooling)

## Database rollout

1. Run `npm run test:db` and `npm run analytics:fixtures`. Apply migrations on the isolated preview database with `DEV_ADMIN_DATABASE_URL` configured. Run preview writes and compare the reports.
2. Confirm the production backup or restore point and current migration history. Obtain authorization before changing production. Apply migrations in order before deploying the application. The runner uses one advisory-lock-protected transaction and a 15-second lock timeout.
3. Deploy with the existing Netlify build. Run the read-only checks below. Keep existing and preview functions on their environment-specific credentials.

```sh
npm run db:migrate:dev
npm run db:migrate:production
```

| Migration | Change and compatibility |
| --- | --- |
| 012 | Raises the internal JSONB serialization ceiling while keeping the HTTP cap. Adds attributed save and its owner-only HMAC function. Revokes runtime execution of standalone completion writers. Existing consented event IDs retain their meaning. Old app versions can still save RSVPs during rollout. Their post-response analytics write will fail after revocation. |
| 013 | Replaces the overview report to use eligible browsers and union activity intervals. Adds a JSON denominator field. No historical rows are rewritten. |
| 014 | Adds the bounded compact behavioral projection alongside the old function and introduces a finite-timestamp check for new or updated rows. `NOT VALID` avoids a historical scan. The table lock is still acquired, so apply during a low-traffic window. |
| 015 | Adds the organizer-only readiness function. All existing indexes remain in place. |
| 016 | Adds the event fact view, transactionally invalidated daily mart, pipeline records, and organizer-only Data Studio readers. The app keeps using live data until the first publication. |
| 017 | Routes eligible unfiltered daily dashboard buckets through published data. The previous signature and fallback stay available during rollout. |

A failed migration transaction rolls back automatically. On application rollback, retain the new schema. The old app can use the original behavioral projection. Its standalone RSVP analytics writer remains revoked, so attribution pauses during rollback. The current RSVP action falls back to the plain save after a database configuration failure that rolled back the attributed statement. Prefer a forward fix to restore telemetry without weakening the runtime privileges. Review historical timestamp anomalies before considering separate constraint validation.

## Read-only smoke test

```sh
curl -sS -D - -o /dev/null https://volleyball-party.paxeri.dev/
curl -sS -D - -o /dev/null https://volleyball-party.paxeri.dev/admin/analytics
curl -sS -D - -o /dev/null https://volleyball-party.paxeri.dev/api/analytics/events
curl -sS -D - -o /dev/null https://volleyball-party.paxeri.dev/api/analytics/health
```

Check the invitation loads on the canonical origin. From a signed-out browser, verify the dashboards show the organizer restriction and the health API returns a generic `401`. A signed-in non-organizer must receive the restriction and a generic `403` from the health API. For the deployed build, GET on the write endpoint returns `405`. An empty same-origin POST without the consent cookie should return `403` before any write. As an authorized organizer, open all three dashboard tabs and **Estado das métricas**. Confirm its response has `private, no-store`, database and report checks succeed, and freshness is consistent with the last known activity. Inspect browser responses for aggregate data only and server logs for recent sanitized outcomes.

The 27 November 2026 anonymous checks received HTTP 403 with private, no-store cache control on the invitation, three dashboards and both analytics paths. The response only established that anonymous requests were blocked from this environment. Migrations 012–015 were subsequently applied to the configured development and production databases. Read-only checks confirmed all 15 migration checksums, the new functions and grants, the legacy writer revocations, and the timestamp constraint in both environments. Application deployment, signed-in organizer checks, freshness, and accepted ingestion remain outstanding. Synthetic events and RSVPs ran only in disposable local clusters. Verify accepted writes with the preview branch.

## Privacy and retention

The existing cleanup defaults to 90 days after receipt and is a dry run without `--apply`. It requires a separately authorized operator decision to delete rows. Host logs, backups and RSVP records have separate retention. Analytics withdrawal stops new collection and clears local tracking state. Historical deletion is a separate operation subject to operator review. Public telemetry uses pseudonymous identity without fingerprinting, and behavioral analytics stores no raw RSVP record ID or account identifier.

Brazilian LGPD Articles 8, 16 and 18 address consent withdrawal, retention exceptions and deletion requests. Review the notice, scope of consent, operator contact, retention and a practical rights-request procedure with the controller. Technical controls alone cannot establish legal compliance. [Brazilian LGPD statutory text](https://planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm)

The Goal 7 [production rollout and scheduling checklist](operational-runbook.md#authorized-production-rollout) covers migrations 016–017, initial reconstruction and protected export verification.
