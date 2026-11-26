-- Synthetic analytics only. Load into the disposable test cluster.
with sample (n, visitor, session, utc, name, section, props) as (
  values
    (1, 9, 9, '2026-11-11 02:59:59', 'page_viewed', null, '{}'),
    (2, 1, 1, '2026-11-11 03:00:00', 'page_viewed', null, '{}'),
    (3, 1, 1, '2026-11-11 03:00:10', 'session_activity', null, '{"activeSeconds":12}'),
    (4, 1, 1, '2026-11-11 03:00:15', 'section_viewed', 'inicio', '{}'),
    (5, 1, 1, '2026-11-11 03:00:25', 'session_activity', null, '{"activeSeconds":8}'),
    (6, 1, 1, '2026-11-11 03:01:00', 'navigation_clicked', 'presenca', '{"source":"desktop"}'),
    (7, 1, 1, '2026-11-11 03:02:00', 'navigation_clicked', 'presenca', '{"source":"desktop"}'),
    (8, 1, 1, '2026-11-11 03:03:00', 'section_viewed', 'presenca', '{}'),
    (9, 1, 1, '2026-11-11 03:04:00', 'confirmation_list_viewed', 'presenca', '{}'),
    (10, 1, 1, '2026-11-11 03:05:00', 'confirmation_list_revealed', 'presenca', '{"confirmedGuests":2}'),
    (11, 1, 1, '2026-11-11 03:06:00', 'rsvp_completed', 'presenca', '{}'),
    (12, 1, 1, '2026-11-11 03:07:00', 'confirmation_list_revealed', 'presenca', '{"confirmedGuests":2}'),
    (13, 1, 1, '2026-11-11 03:08:00', 'navigation_clicked', 'presenca', '{"source":"mobile"}'),
    (14, 1, 2, '2026-11-12 03:00:00', 'page_viewed', null, '{}'),
    (15, 1, 2, '2026-11-12 03:00:10', 'session_activity', null, '{"activeSeconds":10}'),
    (16, 1, 2, '2026-11-12 03:01:00', 'section_viewed', 'expectativas', '{}'),
    (17, 1, 2, '2026-11-12 03:02:00', 'playground_viewed', 'expectativas', '{"scene":"copacabana-v1"}'),
    (18, 1, 2, '2026-11-12 03:03:00', 'sticker_selected', 'expectativas', '{"scene":"copacabana-v1","stickerId":"paredao","collectionId":"beach"}'),
    (19, 1, 2, '2026-11-12 03:04:00', 'sticker_selected', 'expectativas', '{"scene":"copacabana-v1","stickerId":"paredao","collectionId":"beach"}'),
    (20, 1, 2, '2026-11-12 03:05:00', 'sticker_placed', 'expectativas', '{"scene":"copacabana-v1","stickerId":"paredao","collectionId":"beach","x":0.2,"y":0.3}'),
    (21, 1, 2, '2026-11-12 03:06:00', 'sticker_repositioned', 'expectativas', '{"scene":"copacabana-v1","stickerId":"paredao","collectionId":"beach","x":0.4,"y":0.3,"previousX":0.2,"previousY":0.3}'),
    (22, 1, 2, '2026-11-12 03:07:00', 'sticker_removed', 'expectativas', '{"scene":"copacabana-v1","stickerId":"personalized","collectionId":"personalized"}'),
    (23, 2, 3, '2026-11-11 04:00:00', 'page_viewed', null, '{}'),
    (24, 2, 3, '2026-11-11 04:01:00', 'rsvp_completed', 'presenca', '{}'),
    (25, 2, 3, '2026-11-11 04:02:00', 'confirmation_list_viewed', 'presenca', '{}'),
    (26, 2, 3, '2026-11-11 04:03:00', 'confirmation_list_revealed', 'presenca', '{"confirmedGuests":2}'),
    (27, 2, 3, '2026-11-11 04:04:00', 'playground_viewed', 'expectativas', '{"scene":"copacabana-v1"}'),
    (28, 2, 3, '2026-11-11 04:05:00', 'navigation_clicked', 'onde', '{"source":"mobile"}'),
    (29, 2, 3, '2026-11-11 04:05:00', 'navigation_clicked', 'onde', '{"source":"desktop"}'),
    (30, 2, 3, '2026-11-11 04:06:00', 'section_viewed', 'onde', '{}'),
    (31, 3, 4, '2026-11-11 05:00:00', 'page_viewed', null, '{}'),
    (32, 3, 4, '2026-11-11 05:00:30', 'section_viewed', 'presenca', '{}'),
    (33, 3, 4, '2026-11-11 05:00:30', 'navigation_clicked', 'presenca', '{"source":"desktop"}'),
    (34, 3, 4, '2026-11-11 05:01:00', 'confirmation_list_viewed', 'presenca', '{}'),
    (35, 3, 4, '2026-11-11 05:02:00', 'rsvp_started', 'presenca', '{}'),
    (36, 3, 4, '2026-11-11 05:03:00', 'rsvp_submitted', 'presenca', '{}'),
    (37, 3, 4, '2026-11-11 05:04:00', 'rsvp_failed', 'presenca', '{"category":"network"}'),
    (38, 3, 4, '2026-11-11 05:05:00', 'navigation_clicked', 'como', '{"source":"desktop"}'),
    (39, 4, 5, '2026-11-12 05:00:00', 'confirmation_list_revealed', 'presenca', '{"confirmedGuests":2}'),
    (40, 4, 5, '2026-11-12 05:00:00', 'rsvp_completed', 'presenca', '{}'),
    (41, 4, 5, '2026-11-12 05:01:00', 'sticker_selected', 'expectativas', '{"scene":"copacabana-v1","stickerId":"goku","collectionId":"dragon-ball-z"}'),
    (42, 5, 6, '2026-11-12 06:00:00', 'confirmation_list_viewed', 'presenca', '{}'),
    (43, 5, 6, '2026-11-12 06:01:00', 'rsvp_completed', 'presenca', '{}'),
    (44, 9, 9, '2026-11-13 03:00:00', 'page_viewed', null, '{}'),
    (45, 1, 1, '2026-11-11 03:05:10', 'rsvp_section_viewed', 'presenca', '{}'),
    (46, 1, 1, '2026-11-11 03:05:20', 'rsvp_started', 'presenca', '{}'),
    (47, 1, 1, '2026-11-11 03:05:50', 'rsvp_submitted', 'presenca', '{}')
)
insert into pesca.analytics_events (id, name, visitor_id, session_id, occurred_at, page_path, section, properties, schema_version)
select ('10000000-0000-' || case when name = 'rsvp_completed' then '8000' else '4000' end || '-8000-' || lpad(n::text, 12, '0'))::uuid,
  name, ('20000000-0000-4000-8000-' || lpad(visitor::text, 12, '0'))::uuid,
  ('30000000-0000-4000-8000-' || lpad(session::text, 12, '0'))::uuid,
  utc::timestamp at time zone 'UTC', '/', section, props::jsonb, 1
from sample;

insert into pesca.guest_profiles (id, full_name, display_name) values
  ('analytics-demo-1', 'Synthetic One', 'Synthetic'),
  ('analytics-demo-2', 'Synthetic Two', 'Synthetic'),
  ('analytics-demo-3', 'Synthetic Three', 'Synthetic');
insert into pesca.rsvps (id, guest_id, attendance_status, hidden, created_at) values
  ('40000000-0000-4000-8000-000000000001', 'analytics-demo-1', 'going', false, '2026-11-11 03:10:00Z'),
  ('40000000-0000-4000-8000-000000000002', 'analytics-demo-2', 'maybe', true, '2026-11-12 03:10:00Z'),
  ('40000000-0000-4000-8000-000000000003', 'analytics-demo-3', 'not_going', false, '2026-11-13 03:00:00Z');
