import { z } from "zod";
import { beachScene } from "../beach-art";
import { stickerCollections, stickerIds } from "../stickers";

export const ANALYTICS_BATCH_SIZE = 20;
export const ANALYTICS_BODY_BYTES = 8_192;
export const ACTIVITY_INTERVAL_SECONDS = 15;
export const ACTIVITY_INTERVAL_MS = ACTIVITY_INTERVAL_SECONDS * 1000;
export const invitationSections = ["inicio", "quando", "onde", "como", "presenca", "expectativas"] as const;
export type InvitationSection = (typeof invitationSections)[number];
export const analyticsDevices = ["mobile", "desktop", "tablet", "unknown"] as const;
export type AnalyticsDevice = (typeof analyticsDevices)[number];
export const rsvpFailureCategories = ["validation", "session_expired", "invite_required", "rate_limited", "unavailable", "network", "sign_in"] as const;
export type RsvpFailureCategory = (typeof rsvpFailureCategories)[number];
export const playgroundScene = beachScene.id;

export const analyticsIdentitySchema = z.strictObject({
  visitorId: z.uuidv4(),
  sessionId: z.uuidv4(),
});
export type AnalyticsIdentity = z.infer<typeof analyticsIdentitySchema>;

const fields = {
  ...analyticsIdentitySchema.shape,
  occurredAt: z.iso.datetime({ precision: 3 }),
  pagePath: z.literal("/"),
  version: z.literal(1),
};
const emptyProperties = z.strictObject({});

const pageViewed = z.strictObject({
  ...fields,
  id: z.uuidv4(),
  name: z.literal("page_viewed"),
  properties: emptyProperties,
});
export const activityIntervals = z.array(z.strictObject({
  fromMs: z.number().int().min(1).max(ACTIVITY_INTERVAL_MS),
  toMs: z.number().int().min(0).max(ACTIVITY_INTERVAL_MS - 1),
  section: z.enum(invitationSections).optional(),
})).min(1).max(16).refine(intervals => intervals.every((interval, index) =>
  interval.fromMs > interval.toMs && (index === 0 || intervals[index - 1].toMs >= interval.fromMs)));

const activityFields = {
  ...fields,
  id: z.uuidv4(),
  name: z.literal("session_activity"),
};
const sessionActivity = z.discriminatedUnion("version", [
  z.strictObject({
    ...activityFields,
    properties: z.strictObject({
      activeSeconds: z.number().int().min(1).max(ACTIVITY_INTERVAL_SECONDS),
    }),
  }),
  z.strictObject({
    ...activityFields,
    version: z.literal(2),
    properties: z.strictObject({
      activeSeconds: z.number().int().min(0).max(ACTIVITY_INTERVAL_SECONDS),
      intervals: activityIntervals,
    }).refine(({ activeSeconds, intervals }) =>
      activeSeconds === Math.floor(intervals.reduce((sum, span) => sum + span.fromMs - span.toMs, 0) / 1000)),
  }),
]);
export const rsvpCompletedEventSchema = z.strictObject({
  ...fields,
  id: z.uuid({ version: "v8" }),
  name: z.literal("rsvp_completed"),
  section: z.literal("presenca"),
  properties: emptyProperties,
});

const section = z.enum(invitationSections);
const rsvpSection = z.literal("presenca");
const playgroundSection = z.literal("expectativas");
const sceneProperties = z.strictObject({ scene: z.literal(playgroundScene) });
const stickerFields = {
  ...sceneProperties.shape,
  stickerId: z.enum([...stickerIds, "personalized"]),
  collectionId: z.enum([...stickerCollections.map(({ id }) => id), "personalized"]),
};
const collectionMatches = ({ stickerId, collectionId }: z.infer<z.ZodObject<typeof stickerFields>>) =>
  stickerId === "personalized"
    ? collectionId === "personalized"
    : stickerCollections.some(({ id, ids }) => id === collectionId && ids.includes(stickerId));
const coordinate = z.number().min(0).max(1);
const placementFields = {
  ...stickerFields,
  placementId: z.uuid({ version: "v8" }).optional(),
  x: coordinate,
  y: coordinate,
};
function behavior<Name extends string, Properties extends z.ZodType, Section extends z.ZodType>(
  name: Name, properties: Properties, sectionSchema: Section,
) {
  return z.strictObject({ ...fields, id: z.uuidv4(), name: z.literal(name), section: sectionSchema, properties });
}

const browserEvents = [
  pageViewed,
  sessionActivity,
  behavior("section_viewed", emptyProperties, section),
  behavior("section_revisited", emptyProperties, section),
  behavior("calendar_clicked", emptyProperties, z.literal("quando")),
  behavior("map_clicked", emptyProperties, z.literal("onde")),
  behavior("navigation_clicked", z.strictObject({
    source: z.enum(["brand", "desktop", "mobile", "cta", "invitation"]),
    currentSection: section.optional(),
  }), section),
  behavior("confirmation_list_viewed", emptyProperties, rsvpSection),
  behavior("confirmation_list_revealed", z.strictObject({ confirmedGuests: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER) }), rsvpSection),
  behavior("confirmation_list_hidden", emptyProperties, rsvpSection),
  behavior("confirmation_list_load_failed", emptyProperties, rsvpSection),
  behavior("rsvp_section_viewed", emptyProperties, rsvpSection),
  behavior("rsvp_started", emptyProperties, rsvpSection),
  behavior("rsvp_submitted", emptyProperties, rsvpSection),
  behavior("rsvp_failed", z.strictObject({ category: z.enum(rsvpFailureCategories) }), rsvpSection),
  behavior("playground_viewed", sceneProperties, playgroundSection),
  behavior("sticker_picker_opened", sceneProperties, playgroundSection),
  behavior("sticker_selected", z.strictObject(stickerFields).refine(collectionMatches), playgroundSection),
  behavior("sticker_placed", z.strictObject(placementFields).refine(collectionMatches), playgroundSection),
  behavior("sticker_repositioned", z.strictObject({ ...placementFields, previousX: coordinate, previousY: coordinate })
    .refine(collectionMatches).refine(({ x, y, previousX, previousY }) => x !== previousX || y !== previousY), playgroundSection),
  behavior("sticker_removed", z.strictObject({
    ...sceneProperties.shape,
    stickerId: z.literal("personalized"),
    collectionId: z.literal("personalized"),
    placementId: placementFields.placementId,
  }), playgroundSection),
] as const;
export const browserEventSchema = z.discriminatedUnion("name", browserEvents);
export const analyticsEventSchema = z.discriminatedUnion("name", [...browserEvents, rsvpCompletedEventSchema]);
export const analyticsEventNames = [...browserEvents, rsvpCompletedEventSchema].map(event =>
  ("shape" in event ? event : event.options[0]).shape.name.value);
export const analyticsBatchSchema = z.strictObject({
  events: z.array(browserEventSchema).min(1).max(ANALYTICS_BATCH_SIZE),
});

export type BrowserEvent = z.infer<typeof browserEventSchema>;
export type AnalyticsEvent = z.infer<typeof analyticsEventSchema>;
export type RsvpCompletedEvent = z.infer<typeof rsvpCompletedEventSchema>;

type SectionEvent = "section_viewed" | "section_revisited" | "navigation_clicked";
export type TrackEventInput = {
  [Name in BrowserEvent["name"]]: [
    name: Name,
    properties: Extract<BrowserEvent, { name: Name }>["properties"],
    ...context: Name extends SectionEvent ? [section: InvitationSection] : [],
  ];
}[BrowserEvent["name"]];

export function trackEventSection(name: BrowserEvent["name"], target?: InvitationSection): InvitationSection | undefined {
  if (name === "section_viewed" || name === "section_revisited" || name === "navigation_clicked") return target;
  if (name === "calendar_clicked") return "quando";
  if (name === "map_clicked") return "onde";
  if (name.startsWith("confirmation_list_") || name.startsWith("rsvp_")) return "presenca";
  if (name.startsWith("playground_") || name.startsWith("sticker_")) return "expectativas";
}

export function sessionEventKey(name: BrowserEvent["name"], section?: InvitationSection) {
  if (name === "section_viewed") return `${name}:${section}`;
  if (name === "confirmation_list_viewed" || name === "rsvp_section_viewed" ||
      name === "playground_viewed" || name === "rsvp_started") return name;
}
