# Data Studio exports and reports

Sign in with an organizer account, open **Lista do organizador → Análise do convite → Data Studio**, then go to **Exportações e relatórios**. Choose **Modelo** and a São Paulo date range, apply any supported filters, then select **Ver prévia** or **Gerar relatório**. Use **Baixar CSV** or **Baixar JSON** to generate a download. Previews display up to 20 rows per table. The result metadata opens below the tables. Select nodes in **Catálogo e linhagem** by diagram or select box. Open an entry in **Histórico do pipeline** to inspect its dates, duration, processed volume, reconciliation and any failure category.

## API and schema

`GET /api/analytics/export` requires a live organizer session. Use `modelo`, `de`, `ate`, and optional `formato=csv|json`. Dates are inclusive in `America/Sao_Paulo`. Internally source ranges begin at the first local day boundary and end at the exclusive next-day boundary. End dates may be today or earlier. The SQL runtime gets a five-second query deadline. Responses are private with no caching, attachments with deterministic filenames, and capped at 1,000,000 UTF-8 bytes. The browser page and API check organizer membership independently.

| Model | Formats | Date cap and optional dimensions | Payload |
| --- | --- | --- | --- |
| `daily` | CSV, JSON | 366 days, fixed São Paulo day | One row per day with activity. Date, events, visitors, sessions, playground interactors, then event kind columns in catalog order. |
| `sections` | CSV, JSON | 366 days, `secao` uses the same exposed-session selection as the overview | One row per invitation section, including zeros, ranked by exposure then section key. |
| `funnel` | CSV, JSON | 31 days, `unidade=session\|visitor`, fixed 24-hour funnel | One row per ordered RSVP step if reportable. Reached count, conversion, abandonment and metric state columns. |
| `cells` | CSV, JSON | 366 days, `cena=copacabana-v1`, `camada=sticker_placed\|sticker_repositioned\|latest` | Approved 24 by 16 grid cells ordered by layer, row and column. An omitted layer returns all permitted layers. |
| `engagement` | JSON | 366 days, `secao` as above | Period visitors, sessions, event counts, active time, section ranking and playground participation. |
| `conversion` | JSON | 31 days, `unidade` as above | Eligible and converted sessions, closed RSVP funnel, reach, starts, observed completions, step rates and dropout. Funnel unit is configurable and session conversion retains its session denominator. |
| `spatial` | JSON | 366 days, `cena` as above | Scene/version, region distribution, sticker and collection popularity, protected cells and layer counts. |
| `lifecycle` | JSON | 366 days, daily series | Period-level engagement and RSVP totals, plus daily visitors and RSVP progression. Equal-length windows at the start and end compare additive event and tracked RSVP counts. An odd middle day stays in the trend but is outside the comparison. The UI reuses the overview's interactive series. |

Requests with unknown, duplicated or inapplicable parameters return 400. Signed-out requests return 401 and signed-in guests return 403. A requested daily range without a current publication returns 409, including after source deletion. Excessive result sizes or behavioral source volume return 422. Database and contract failures return a generic 503. Empty daily and suppressed funnel artifacts can have zero rows with schema headers intact. Status and metric-state values indicate empty, suppressed, limited or unavailable data. The overview-based aggregates have the existing organizer-only cohort rules. Spatial and behavioral queries preserve their existing suppression thresholds.

For the published local browser fixture, open this path from the same origin in an already signed-in organizer browser. Change the dates for your own reporting range.

```text
/api/analytics/export?modelo=daily&de=2026-11-11&ate=2026-11-12&formato=csv
```

CSV has a UTF-8 BOM, comma delimiters, CRLF records, doubled embedded quotes, empty null fields and a fixed header. Spreadsheet formula prefixes are neutralized in text fields. Import as UTF-8 in Excel, Google Sheets or R. In pandas, use `pandas.read_csv(path, encoding="utf-8-sig")`. CSV metadata is in the same response as base64url-encoded JSON in `X-Analytics-Metadata`. HTTP clients can save that header alongside the CSV. JSON uses `metadata`, `status`, `summary`, and `tables`. Each table includes ordered `columns` and aligned `rows`. Use those arrays to build a data frame. Rates are fractions and absent metrics are null with a state where applicable. Parquet was deferred to keep this small payload and tooling surface simple.

## Snapshot and reproducibility

```mermaid
flowchart LR
  A[Organizer session] --> B[Validated report parameters]
  B --> C[One PostgreSQL statement snapshot]
  C --> D[Published daily rows or live report projections]
  C --> E[Source observation and global publication checkpoint]
  D --> F[Approved report tables and metric states]
  E --> G[Metadata, canonical content hash and attachment]
  F --> G
```

Metadata includes dataset/report key, schema version, metric version, source model, parameters, timezone, generation and observation times, latest receipt for the selected event, global publication checkpoint, row count and known limitations. The event snapshot includes its UUID, name, scheduled start, time zone and revision. Behavioral results also record the cutoff and inactivity setting. The latest event receipt can be outside the requested period and can move after retention. The global publication checkpoint identifies the latest successful job observed by the same statement. Each populated daily mart row carries its own producing run ID in PostgreSQL, so one artifact can contain days from different successful jobs.

SHA-256 covers canonical report data, the event snapshot, and the schema, metric and parameter contract. Execution IDs and generation timestamps stay outside the hash. Unchanged content under equivalent parameters hashes identically across CSV and JSON dataset selections. A live report can change as the behavioral cutoff advances, new data arrives or historical events are removed. Preview and download are separate observations. Keep the downloaded file and CSV response metadata if an exact delivered artifact is needed. The server generates current-data results on request and retains no export or report snapshots. Retention and privacy deletions can limit future reconstruction.

Exports exclude pseudonymous IDs, event properties, placement IDs and personal RSVP records. Direct PostgreSQL table and view access remains restricted. The API accepts approved named models and parameterized inputs.
