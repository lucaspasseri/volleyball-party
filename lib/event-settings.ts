import { localDateTime, type EventConfiguration } from "./event";

export function eventSettingsValues(event: EventConfiguration) {
  return {
    name: event.name, organizer_name: event.organizer_name, age: String(event.age),
    starts_at: localDateTime(new Date(event.starts_at), event.timezone),
    ends_at: localDateTime(new Date(event.ends_at), event.timezone),
    timezone: event.timezone,
    location_name: event.location_name, city: event.city,
    meeting_point: event.meeting_point ?? "", nearby_reference: event.nearby_reference ?? "",
    latitude: event.latitude?.toString() ?? "", longitude: event.longitude?.toString() ?? "",
    welcome_message: event.welcome_message, court_count: String(event.court_count),
    shade_message: event.shade_message, bring_message: event.bring_message,
    rsvp_enabled: event.rsvp_enabled,
    rsvp_deadline: event.rsvp_deadline ? localDateTime(new Date(event.rsvp_deadline), event.timezone) : "",
  };
}

export type EventSettingsValues = ReturnType<typeof eventSettingsValues>;

export function eventSettingsInput(values: EventSettingsValues) {
  const optionalText = (value: string) => typeof value === "string" ? value.trim() || null : value;
  const number = (value: string) => typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  const coordinate = (value: string) => value === "" ? null : number(value);
  return {
    ...values,
    age: number(values.age),
    court_count: number(values.court_count),
    latitude: coordinate(values.latitude),
    longitude: coordinate(values.longitude),
    meeting_point: optionalText(values.meeting_point),
    nearby_reference: optionalText(values.nearby_reference),
    rsvp_deadline: optionalText(values.rsvp_deadline),
  };
}
