import { z } from "zod";

const label = (max: number) => z.string().trim().min(1, "Preencha este campo.").max(max);
const instant = z.iso.datetime({ offset: true, error: "Informe uma data e hora válidas. Escolha outro horário se houver uma mudança de fuso." });
const timeZone = label(80).refine(zone => {
  if (!/^(UTC|[A-Za-z_]+\/[A-Za-z0-9_+/-]+)$/.test(zone)) return false;
  try {
    new Intl.DateTimeFormat("pt-BR", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}, "Informe um fuso IANA, por exemplo America/Sao_Paulo.");

const details = z.object({
  name: label(80),
  organizer_name: label(60),
  age: z.number().int().min(1).max(150),
  timezone: timeZone,
  location_name: label(100),
  city: label(100),
  meeting_point: label(160).nullable(),
  nearby_reference: label(160).nullable(),
  latitude: z.number().min(-90).max(90).nullable(),
  longitude: z.number().min(-180).max(180).nullable(),
  welcome_message: label(500),
  court_count: z.number().int().min(0).max(20),
  shade_message: label(500),
  bring_message: label(500),
  rsvp_enabled: z.boolean(),
});

const timestamps = z.object({
  starts_at: instant,
  ends_at: instant,
  rsvp_deadline: instant.nullable(),
});

function validateDetails(value: z.infer<typeof details>, ctx: z.RefinementCtx) {
  if ((value.latitude === null) !== (value.longitude === null)) {
    ctx.addIssue({ code: "custom", path: [value.latitude === null ? "latitude" : "longitude"], message: "Preencha as duas coordenadas ou deixe ambas em branco." });
  }
}

function validateSchedule(value: z.infer<typeof timestamps>, ctx: z.RefinementCtx) {
  if (Date.parse(value.ends_at) <= Date.parse(value.starts_at)) {
    ctx.addIssue({ code: "custom", path: ["ends_at"], message: "O término deve ser posterior ao início." });
  }
  if (value.rsvp_deadline && Date.parse(value.rsvp_deadline) > Date.parse(value.starts_at)) {
    ctx.addIssue({ code: "custom", path: ["rsvp_deadline"], message: "O prazo deve ser até o início do evento." });
  }
}

export const eventConfigurationSchema = details.extend(timestamps.shape)
  .superRefine(validateDetails).superRefine(validateSchedule);
export const eventSchema = details.extend(timestamps.shape).extend({
  id: z.uuid(),
  revision: z.number().int().positive(),
}).superRefine(validateDetails).superRefine(validateSchedule);

export type EventConfiguration = z.infer<typeof eventConfigurationSchema>;
export type Event = z.infer<typeof eventSchema>;
export type EventSchedule = Pick<EventConfiguration, "starts_at" | "ends_at" | "timezone">;

export function localDateTime(date: Date, timezone: string) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(date).replace(" ", "T");
}

function wallTimeAt(instant: number, timezone: string) {
  return localDateTime(new Date(instant), timezone);
}

function fromWallTime(value: string, timezone: string, previous?: string | null) {
  if (previous && wallTimeAt(Date.parse(previous), timezone) === value) return previous;
  const utc = Date.parse(`${value}:00Z`);
  if (!Number.isFinite(utc) || new Date(utc).toISOString().slice(0, 16) !== value) return null;
  // Sample offsets on both sides of a possible clock change. A gap has no
  // matching instant and an overlap has two, so the administrator can pick a different time.
  const offsets = new Set([-36, 0, 36].map(hours => {
    const sample = utc + hours * 3_600_000;
    return Date.parse(`${wallTimeAt(sample, timezone)}:00Z`) - sample;
  }));
  const matches = [...offsets].map(offset => utc - offset)
    .filter(candidate => wallTimeAt(candidate, timezone) === value);
  return matches.length === 1 ? new Date(matches[0]).toISOString() : null;
}

const localInstant = z.iso.datetime({ local: true, precision: -1 })
  .refine(value => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value), "Informe a data e a hora locais.");
const eventSettingsSchema = details.extend({
  starts_at: localInstant,
  ends_at: localInstant,
  rsvp_deadline: localInstant.nullable(),
});

export function parseEventSettings(input: unknown, previous?: EventConfiguration) {
  const parsed = eventSettingsSchema.safeParse(input);
  if (!parsed.success) return parsed;
  const timezone = new Intl.DateTimeFormat("pt-BR", { timeZone: parsed.data.timezone }).resolvedOptions().timeZone;
  return eventConfigurationSchema.safeParse({
    ...parsed.data,
    timezone,
    ...Object.fromEntries((["starts_at", "ends_at", "rsvp_deadline"] as const).map(key => [
      key,
      parsed.data[key] === null ? null : fromWallTime(parsed.data[key], timezone, previous?.[key]) ?? "",
    ])),
  });
}

export function formatEvent(schedule: EventSchedule) {
  const date = new Date(schedule.starts_at);
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("pt-BR", { ...options, timeZone: schedule.timezone }).format(date);
  const hour = (value: string) => {
    const [, time] = localDateTime(new Date(value), schedule.timezone).split("T");
    const [hours, minutes] = time.split(":");
    return `${Number(hours)}h${minutes === "00" ? "" : minutes}`;
  };
  const localStart = localDateTime(date, schedule.timezone).slice(0, 10);
  const localEnd = localDateTime(new Date(schedule.ends_at), schedule.timezone).slice(0, 10);
  const endDay = localStart === localEnd ? "" : ` de ${localEnd.split("-").reverse().join("/")}`;
  return {
    date: localStart,
    dateLabel: format({ day: "2-digit", month: "long", year: "numeric" }),
    numericDate: format({ day: "2-digit", month: "2-digit", year: "numeric" }),
    compactDate: format({ day: "2-digit", month: "short", year: "numeric" })
      .replace(/ de |\./g, " ").replace(/\s+/g, " ").trim().toUpperCase(),
    weekday: format({ weekday: "long" }),
    year: format({ year: "numeric" }),
    monthName: format({ month: "long" }),
    startHour: hour(schedule.starts_at),
    hoursLabel: `${hour(schedule.starts_at)} às ${hour(schedule.ends_at)}${endDay}`,
  };
}

type Location = Pick<EventConfiguration, "location_name" | "city" | "meeting_point" | "nearby_reference" | "latitude" | "longitude">;

export function formatLocation(event: Location) {
  const { location_name, city, meeting_point, nearby_reference, latitude, longitude } = event;
  const region = `${location_name}, ${city}`;
  const query = latitude !== null && longitude !== null
    ? `${latitude},${longitude}`
    : [meeting_point, region].filter(Boolean).join(", ");
  return {
    region,
    label: `${location_name} — ${meeting_point ?? "Posto a definir"} — ${nearby_reference ? `próximo a ${nearby_reference}` : "próximo às barracas a definir"}.`,
    mapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`,
    embedUrl: `https://maps.google.com/maps?q=${encodeURIComponent(query)}&z=${meeting_point ? 17 : 14}&output=embed`,
  };
}

export function courtInstructions(event: EventConfiguration) {
  const { court_count } = event;
  const hours = formatEvent(event).hoursLabel;
  const reservation = court_count === 1 ? "Uma quadra de vôlei estará reservada"
    : court_count === 2 ? "Duas quadras de vôlei estarão reservadas"
    : `${court_count} quadras de vôlei estarão reservadas`;
  return court_count ? `${reservation} para nós das ${hours}.` : `Nosso encontro vai das ${hours}.`;
}

export function acceptsRsvp(event: Pick<EventConfiguration, "rsvp_enabled" | "rsvp_deadline">, now = Date.now()) {
  return event.rsvp_enabled && (!event.rsvp_deadline || now < Date.parse(event.rsvp_deadline));
}

const venueAndScheduleFields = [
  "starts_at", "ends_at", "timezone", "location_name", "city", "meeting_point",
  "nearby_reference", "latitude", "longitude",
] as const;

export function eventDetailsChanged(previous: EventConfiguration, next: EventConfiguration) {
  return venueAndScheduleFields.some(key => {
    if (key === "starts_at" || key === "ends_at") return Date.parse(previous[key]) !== Date.parse(next[key]);
    return previous[key] !== next[key];
  });
}
