import { z } from "zod";
import { activityIntervals, analyticsDevices, analyticsEventNames, invitationSections } from "../events";

const event = z.object({
  name: z.enum(analyticsEventNames),
  at: z.number().int(),
  ingestedAt: z.number().int(),
  section: z.enum(invitationSections).nullable(),
  attendance: z.boolean().nullable(),
  device: z.enum(analyticsDevices).nullable(),
  seconds: z.number().int().min(1).max(15).nullable(),
  intervals: activityIntervals.nullable(),
});

// The compact PostgreSQL projection removes repeated keys from the wire.
const compactEvent = z.tuple([
  event.shape.name, event.shape.at, event.shape.ingestedAt, event.shape.section,
  event.shape.attendance, event.shape.device, event.shape.seconds, event.shape.intervals,
]).transform(([name, at, ingestedAt, section, attendance, device, seconds, intervals]) => ({
  name, at, ingestedAt, section, attendance, device, seconds, intervals,
}));

export const behavioralSource = z.discriminatedUnion("status", [
  z.object({ status: z.literal("too_large") }),
  z.object({
    status: z.literal("ok"), from: z.number().int(), to: z.number().int(), cutoff: z.number().int(),
    buckets: z.array(z.number().int()),
    sessions: z.array(z.object({
      visitor: z.uuid(), session: z.uuid(), returning: z.boolean(),
      events: z.array(z.union([compactEvent, event])).nonempty(),
    })),
  }),
]);

export type BehavioralEvent = z.infer<typeof event>;
export type BehavioralSource = Extract<z.infer<typeof behavioralSource>, { status: "ok" }>;
