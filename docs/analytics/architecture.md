# Analytics lifecycle

First-party analytics describes consenting browsers. The invitation, attendance list, stickers, and RSVP have their own data paths. An analytics delivery failure leaves the browser free to use them.

```mermaid
flowchart LR
  A["Browser interaction"] --> B{"Opt-in cookie"}
  B -->|Allowed| C["Strict versioned event schema"]
  C --> D["Bounded in-memory queue"]
  D --> E["Same-origin POST"]
  E --> F{"Consent, size, shape and time window"}
  F --> G["PostgreSQL global request budget"]
  G --> H["Atomic insert and deduplication"]
  E -->|Transient failure| D
  R["Authenticated RSVP save"] --> S["Optional consented attribution in a SQL subtransaction"]
  S --> H
  H --> I["Protected date-scoped SQL reports"]
  I --> J["Analytics transformations and privacy suppression"]
  J --> K["React, SVG and D3 dashboard"]
  F --> L["Structured request outcomes"]
  H --> M["Read-only quality verification and readiness probe"]
```

## Browser delivery and database semantics

- The browser holds up to 20 new events. One regular delivery and, on page hide, a second delivery may be in flight. Two failed batches can wait for replay. Replay reuses the original serialized batch and IDs. The browser allows up to three attempts per batch with jittered backoff, a five-second timeout per attempt and a five-minute retry lifetime from the first attempt. HTTP 408, 429, 5xx and transport failures are retryable. A 429 pauses new sends from that tab as well as retries. `Retry-After` is honored up to one minute.
- Consent withdrawal clears the queue, pending retries, identity, and once-per-session markers, and aborts in-flight fetches in that tab. Other tabs receive a storage notification and also check the current cookie before sending. Previously committed events and requests already being processed can survive withdrawal. The browser can drop batches on shutdown, storage failures, queue overflow, or when the retry budget expires. Cookies and IDs may also be blocked by browser settings.
- The API checks exact origin, Fetch Metadata when present, consent, JSON content type, the 8,192-byte HTTP limit, and a maximum of 20 strictly validated events. It caps stream reads at three seconds. Version 1 covers standard events and legacy whole-second activity samples. Version 2 permits ordered, bounded activity spans. Unknown keys or versions reject the entire request. The server-confirmed RSVP event is excluded from the browser schema. For a valid batch, persistence requires the active invitation UUID. The client discards a stale batch after a 409. [Ingestion](../../lib/analytics/ingestion.ts) · [Event scoping](../EVENTS.md)
- In PostgreSQL, one request uses one atomic insert statement. A successful response returns `inserted` and `duplicates`. A replayed event ID or a second once-per-session exposure is reported as a duplicate. Each new document view or intentional repeated action gets its own ID. A permanent 4xx rejects the entire batch. A 429 leaves it unwritten. A 503 or transport failure can be ambiguous when the database commits before the client receives its response. The primary key and uniqueness index provide deduplication for retained events. Delivery is best effort.
- PostgreSQL enforces a shared 240-valid-requests-per-minute fixed-window budget across function instances. Its singleton row serializes that very short database operation. The budget does not identify senders. A caller able to submit valid browser telemetry can consume the shared budget. The API is suitable for opted-in behavioral observations, with limited assurance against fabricated browser events.

## Identity, time and ordering

The browser uses random UUIDs in origin-scoped local storage. The visitor ID rotates after 90 days and the session ID rotates after the configured inactivity interval, 30 minutes by default. A switch to another invitation also renews these IDs. Tabs usually share an identity. A race during first identity allocation, storage clearing, changes in consent, or clock changes can split observations. Database constraints deduplicate the same IDs and once-per-session signals even with concurrent deliveries. Observed browsers can differ from actual guest counts as guests change devices, decline consent, or clear storage.

The browser owns `occurred_at` for its events. The server accepts timestamps within one hour before and five minutes after request receipt. PostgreSQL records `ingested_at` independently. RSVP attribution uses a single database time for both fields. Late accepted events can revise recent reports. UTC instants are stored as `timestamptz`. Dashboard date filters use inclusive calendar dates in `America/Sao_Paulo` with half-open UTC boundaries. A behavioral cohort starts at its first retained event. An inactivity gap expires the observed sequence, including repeated stale callbacks carrying the same session ID. Session display order uses occurrence time, receipt time and event ID. A funnel requires strictly increasing occurrence times, so tied events cannot establish progression.

## RSVP write and report boundaries

The Next.js action validates the live account, RSVP input and consent. The database wrapper first calls the existing RSVP save. For a successful save with valid attribution, PostgreSQL generates the existing HMAC-derived event ID and writes the event before commit. An analytics-specific insert error rolls back its subtransaction and returns a fixed outcome for logging. The runtime role cannot call the legacy standalone completion writers. The wrapper and reports assume the runtime account is held only by the trusted application server. The browser's IDs remain self-reported.

Report entry points verify the live Neon session and SQL organizer membership. SQL filters and aggregates relational data. TypeScript decodes the bounded behavioral projection, applies session logic and suppresses small cohorts. React and D3 render the report with no shared cache. The SQL readiness endpoint runs lightweight probes on a deliberately narrow date and returns timestamps to organizers. Browser request acceptance is monitored through actual ingestion logs.

See the [metric catalog](../ANALYTICS-METRICS.md), [data quality and observability](data-quality.md) and [production runbook](operational-runbook.md).

The [Goal 7 data platform](data-platform.md) builds on these boundaries with a curated event projection, an atomically published daily mart, and a protected catalog and export service.
