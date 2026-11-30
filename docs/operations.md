# Development and operations

## Local setup

Use Node.js 22 and npm. Verification for this milestone used Node.js 22.23.3, npm 10.9.9 and PostgreSQL 18.7. CI pins the Node.js major version and installs PostgreSQL from its runner. Work from the repository root.

```sh
npm ci
test -e .env.local || cp .env.example .env.local
```

1. Choose a development Neon branch or a local PostgreSQL database. Put `psql` on your path. Connect directly to the development database as its owner and create the application role if needed.

   ```sql
   CREATE ROLE pesca_runtime LOGIN;
   \password pesca_runtime
   SELECT format('GRANT CONNECT ON DATABASE %I TO pesca_runtime', current_database()) \gexec
   ```

2. Export the direct owner URL as `DEV_ADMIN_DATABASE_URL` in the operator shell. Run `npm run db:migrate:dev`. Alternatively, store the URL in the ignored `.env.dev-admin` file and run `node --env-file=.env.dev-admin scripts/migrate.mjs dev`. The runner creates the schema and installs `pgcrypto`. A fresh database gets the current invitation settings and an optional invite code switched off. The disposable test harness supplies synthetic records for browser and analytical verification.
3. Fill in `.env.local` using [the template](../.env.example). Use a pooled Neon URL for the runtime role and URL-encode the password. Use a direct connection for owner and pipeline commands. For Neon URLs, use `sslmode=verify-full`.
4. To exercise actual Google sign-in locally, enable it in Managed Better Auth for the development Neon branch and register the app's exact origin as trusted. If configuring your own Google client, register **Neon's provider callback** in Google and store the client credentials in Neon. The app's `/auth/callback` handles the return to the invitation. Auth can remain unset for local read-only invitation access with RSVP unavailable. [Neon OAuth setup](https://neon.com/docs/auth/guides/setup-oauth)
5. Run `npm run dev` and open the exact origin in `SITE_URL`. Open the organizer list after signing in with a subject granted organizer access. For synthetic sign-in and role fixtures, see [Testing](analytics/testing.md) and the [organizer guide](RSVP.md).

| Variable | Scope |
| --- | --- |
| `SITE_URL` | Canonical origin for links, metadata, OAuth callbacks, and request origin checks. Default local origin for this setup is `http://localhost:3000`. Use the preview's exact HTTPS origin for preview deployments. |
| `DATABASE_URL` | App-only connection using the schema's limited `pesca_runtime` role. |
| `NEON_AUTH_BASE_URL`, `NEON_AUTH_COOKIE_SECRET` | Auth URL including its path and a stable server-only cookie secret for that environment. Generate a cookie secret with `openssl rand -base64 32`. |
| `ANALYTICS_RSVP_SECRET` | Stable server-only secret for opt-in attribution. Generate with `openssl rand -hex 32`. Rotation changes derived analytics IDs. |
| `NEXT_PUBLIC_ANALYTICS_SESSION_IDLE_MINUTES` | Optional build-time override for both client and report session logic. Default is 30 minutes. |
| `DEV_ADMIN_DATABASE_URL`, `ADMIN_DATABASE_URL` | Direct connections used by the corresponding operator commands. Keep them out of application and preview environment variables. |
| `DEV_DATABASE_IDENTITY` | Exact development target for organizer and cleanup operations. |
| `ORGANIZER_USER_ID` | Operator-only authenticated Neon Auth user ID, configured separately in `.env.dev-admin` and `.env.admin`. See [organizer access](RSVP.md#acesso-do-organizador). |
| `ANALYTICS_PIPELINE_DATABASE_URL`, `ANALYTICS_PIPELINE_BATCH_DAYS`, `ANALYTICS_RETENTION_DAYS` | Operator settings for pipeline credentials, batch size, and retention. [Pipeline and recovery](analytics/operational-runbook.md#data-studio-pipeline) · [Retention](analytics/production-readiness.md#privacy-and-retention) |

## Migrations and deployment

The [migration runner](../scripts/migrate.mjs) checks the database target, takes a transaction lock and records migration checksums. Apply pending migrations through 023 in development or preview first. Append a new migration to change SQL. For an older installation with no recorded migration history, compare schema and initialization data with a clean database before using `--baseline NNN_name.sql`.

Organizer and cleanup commands require an exact development identity in `DEV_DATABASE_IDENTITY`: `project-id/branch-id/database` for Neon, or `local/database/port` for a loopback PostgreSQL connection. Set it independently after checking the intended target; for the currently configured local database the value is `local/volleyball_party_dev/5432`. Production is pinned to the known Neon project, branch and database. Organizer initialization additionally requires the same branch's `neon_auth."user"` table and an existing `ORGANIZER_USER_ID`. Local PostgreSQL without Neon Auth cannot verify or initialize that user.

### Remove application test data

These commands affect **all events** and all guest and analytics data, including any real records. Review the counts and target before applying; obtain authorization separately before any persistent cleanup. They preserve schema, migration history, Auth users, organizers, event settings, reference zones and static assets. The apply operation locks affected tables and deletes in one transaction, including guest photos, RSVP records, placements, analytics events, rate limits, derived daily facts, pipeline runs, publication and dirty-day state. Stop guest traffic and the analytics pipeline first; restart the pipeline with a full publication when new data is available. The preview is read-only and its counts can change before apply.

```sh
# Configure DEV_DATABASE_IDENTITY in the ignored .env.dev-admin first.
npm run db:cleanup:dev
npm run db:cleanup:production
# Only after explicitly authorizing cleanup and verifying the printed target:
npm run db:cleanup:dev -- --apply
npm run db:cleanup:production -- --apply --confirm-production
```

Use a database restore point before applying. Never commit operator environment files. A cleanup is not reversible except by restoring a backup.

1. Use separate database, Auth and analytics secrets for development, previews and production. Check the backup or branch restore point and compare pre-release counts on an isolated copy. Verify the event backfill and compare RSVP, placement and analytics totals. [Event migration and deployment](EVENTS.md#migration-and-deployment)
2. An authorized operator applies `npm run db:migrate:production` using the direct owner connection in `ADMIN_DATABASE_URL` before publishing code that requires it. The migrations can hold table locks. Plan the rollout for a low-traffic period. A failed migration rolls back its transaction. Confirm schema compatibility before rolling back the application.
3. Netlify builds from the repository root with `npm run build` and serves the `.next` output via its Next.js adapter. Configure runtime variables in the matching Netlify context and build-time values before building. Use `https://volleyball-party.paxeri.dev` as production `SITE_URL`. Check the actual deploy and alias behavior after publishing. [Repository redirect](../netlify.toml) · [Netlify Next.js guide](https://docs.netlify.com/build/frameworks/framework-setup-guides/nextjs/overview/)
4. Sign in as an authorized organizer after rollout and verify visible RSVP totals, moderation access, settings, health and exports. Recheck the signed-out boundary and guest visibility using production reads. Exercise actual saves, consented ingestion, withdrawal and pipeline recovery in an isolated preview. [Hosted RSVP checks](RSVP.md#verificação-no-ambiente-hospedado) · [Production smoke test](analytics/production-readiness.md#read-only-smoke-test)

## Operator commands

Run the following against a development target. Use the operator shell for commands that read `DEV_ADMIN_DATABASE_URL` directly. `status`, `reconcile`, quality verification, and the event creation and activation previews are read-only. Migrations, pipeline publication, event changes and retention with `--apply` modify the selected database.

```sh
npm run analytics:fixtures
npm run analytics:verify -- dev
npm run analytics:pipeline -- dev status
npm run analytics:pipeline -- dev full
npm run analytics:pipeline -- dev incremental
npm run analytics:pipeline -- dev reconcile
npm run event -- dev status
```

Use `full` to initialize if the status shows no first publication. Use incremental runs to process the dirty queue and `backfill FROM TO --plan` to inspect a historical range before publishing it. See the [analytics runbook](analytics/operational-runbook.md) for retries, reconciliation, recovery, and the separately authorized production schedule. The automatic schedule is commented out in the repository workflow. Retention is a separate operator action. Preview its row count with `npm run analytics -- dev cleanup`.

- **Edit this event.** On the invitation, sign in as organizer. Open **Lista do organizador → Configurações do evento**, update the desired fields and choose **Salvar configurações**. Recheck the public view and calendar. [Event edit procedure](EVENTS.md#edit-the-current-invitation)
- **Export analytics.** Open **Lista do organizador → Análise do convite → Data Studio**, choose an approved model and date range, then use **Baixar CSV** or **Baixar JSON**. The dashboard can export the active event. The owner can scope protected SQL to an archived event. Keep exports private. [Data Studio and API](analytics/data-exports.md) · [Historical data export](EVENTS.md#initialize-a-future-birthday)
- **Prepare another birthday.** Create and validate settings for an inactive event, then activate it with the expected current UUID. Verify the new public invitation and the continued availability of historical reporting. [Setup and exact CLI steps](EVENTS.md#initialize-a-future-birthday)
- **Build and test locally.** Use `npm run build` and `npm start` for the optimized app. The [testing guide](analytics/testing.md) covers the local Auth fixture, disposable databases and verification commands.

## Before sharing the invitation

- [ ] Confirm the actual Netlify revision and production migrations through 023. Verify the canonical site and the Netlify alias against the current configuration.
- [ ] Check the public date and time, meeting point and directions against the organizer's plans. The 27 November 2026 public calendar listed 7 January 2027, 09:00–17:00 São Paulo time, at Praia de Copacabana with the meeting-point placeholder. Confirm the exact meeting point and nearby reference before guests rely on the directions.
- [ ] Check production runtime variables and organizer access. Confirm the real sign-in return path and RSVP availability without creating synthetic production replies. Verify the RSVP and public list in isolated preview, and check existing records or observe the first real RSVP with the guest's permission.
- [ ] Confirm default consent and opt-out in the hosted invitation. Verify accepted ingestion on preview. Review production health, freshness, and logs when the analytics routes are deployed.
- [ ] Confirm a restore point, data-retention procedure, current publication status and pipeline ownership. If daily exports are needed, verify one publication and reconciliation and decide whether to run the protected workflow on demand or enable its schedule.

See [Goal 8B verification](consolidation.md#verification) for the recorded local and hosted outcomes.
