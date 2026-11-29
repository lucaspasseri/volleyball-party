# Application architecture

Next.js renders the invitation and organizer pages on Netlify. The invitation is in Brazilian Portuguese. Its one shared Copacabana artwork is part of the application and can be used with a different physical venue.

## Application boundaries

| Area | Responsibilities and implementation |
| --- | --- |
| Public render | [Invitation page](../app/page.tsx) loads the active event and renders the six sections. [The request-memoized loader](../lib/event-server.ts) also supplies settings to metadata. Calendar and Open Graph routes load current settings on demand. |
| Interactive client | Components in [sections](../components/sections), [shared UI](../components/ui), and [beach](../components/beach) handle forms, reveal states, motion, touch and keyboard actions. Sensitive reads and persistence stay behind server actions and routes. |
| Data access | [Database access](../lib/db.ts) uses a small `pg` pool and parameterized statements. The pooled runtime role executes granted functions. A separate direct owner connection applies migrations and runs maintenance commands. Protected analytical reads have a server-side deadline. |
| Session and authorization | [Neon Auth](../lib/auth/server.ts) verifies a live Google-backed session. [Proxy](../proxy.ts) handles SDK session cookies and cache headers. The application obtains the actor from the verified session. PostgreSQL functions check guest ownership, visibility and organizer membership. An organizer navigation link provides no authority by itself. |
| Organizer | [Organizer list](../app/organizador/page.tsx) supports moderation and attendance CSV. [Event settings](../app/admin/event/page.tsx) update the current event with revision checks. [Analytics](ANALYTICS.md) and [Data Studio](analytics/data-exports.md) serve protected aggregates and exports. |
| External services | Netlify runs the Next.js application. Neon hosts PostgreSQL and Google-backed Auth. Open-Meteo serves weather data via the server, and Google Maps handles the venue embed and directions. [Deployment and environments](operations.md) |

## RSVP and beach

```mermaid
flowchart LR
  G[Guest browser] -->|Google sign-in| Auth[Neon Auth]
  G -->|RSVP form| Save[Server Action]
  Auth -->|Live session| Save
  Save --> P[(Event-scoped PostgreSQL)]
  P -->|Count and consent-filtered names| List[Attendance]
  G -->|Sticker or photo action| Beach[Beach and photo handlers]
  Beach --> P
  P -->|Eligible placements and permitted portraits| Scene[Shared scene]
  Save -->|Optional consented attribution| Analytics[Analytics log]
```

[RSVP action](../app/actions/rsvp.ts) validates the payload and authenticated account. The database checks the active event, access code when enabled, RSVP availability for new replies, and permissions. A guest can save a going, maybe, or declined response. The list fetches current public details on demand. Signed-in guests can edit existing responses and withdraw visibility. Moderation removes hidden participation from public counts and the scene. [Participation migration](../db/019_event_participation.sql) · [RSVP guide](RSVP.md)

The [beach experience](../components/beach/beach-experience.tsx) combines the artwork, scene viewport, sticker catalog and placement editor. The same normalized geometry drives rendering and interaction. Eligibility depends on the saved RSVP. A change away from going hides the placement and retains its position for a future confirmation. The guest can opt into sharing their sticker and separately approve use of a portrait. [Photo handling](../app/api/character-photo/route.ts) bounds uploads, re-encodes images and stores the bytes in PostgreSQL. The [photo reader](../app/api/character-photo/%5Bid%5D/route.ts) checks visibility and uses private, no-store responses. [Playground](PRAIA.md) · [Portraits](PERSONAGENS.md)

## Event and environment

The UUID in `pesca.events` identifies an event independently of editable settings. `pesca.active_event` points to the sole public invitation. New requests use current settings. Writes carrying a stale event identity fail and prompt a refresh. Historical participation and analytics remain linked to their event. The shared organizer list and sticker catalog span events. An event is a data boundary inside one personal application. Development, preview and production each use separate credentials and database state. [Event configuration and reuse](EVENTS.md)

Analytics has its own ingestion path, and the RSVP write isolates optional attribution failures. The invitation still needs a valid active-event database row to show the schedule and venue. It displays an unavailable message when that configuration cannot be read. [Analytics lifecycle](analytics/architecture.md)
