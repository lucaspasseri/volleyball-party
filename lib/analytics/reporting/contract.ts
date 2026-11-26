import { z } from "zod";
import { analyticsEventSchema, invitationSections } from "../events";

export const reportEventNames = z.enum(analyticsEventSchema.options.map((event) => event.shape.name.value));
export type ReportEventName = z.infer<typeof reportEventNames>;

const count = z.number().int().nonnegative();
const eventCounts = z.partialRecord(reportEventNames, count);
export const analyticsReportSchema = z.object({
  overview: z.object({
    events: count, visitors: count, sessions: count, returning: count, converted: count,
    sampled: count, seconds: count, savedRsvps: count,
  }),
  guestList: z.object({
    exposed: count, revealed: count, exposedAndRevealed: count, repeatedReveals: count,
    revealedConverted: count, unrevealedConverted: count, before: count, after: count, tied: count,
    paired: count, meanSeconds: z.number().nonnegative().nullable(),
  }),
  playground: z.object({
    visitors: count, interactors: count, participants: count,
    stickers: z.array(z.object({ sticker: z.string(), selections: count })),
    collections: z.array(z.object({ collection: z.string(), selections: count })),
  }),
  sections: z.array(z.object({
    section: z.enum(invitationSections), exposed: count, clicks: count, clickSessions: count,
    eligible: count, reached: count, engaged: count, exposedAndEngaged: count,
  })),
  eventCounts,
  buckets: z.array(z.object({
    instant: z.iso.datetime(), visitors: count, sessions: count, playgroundInteractors: count, eventCounts,
  })),
});
export type AnalyticsReport = z.infer<typeof analyticsReportSchema>;
