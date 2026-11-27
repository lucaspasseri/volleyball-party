import { courtInstructions, formatLocation, type Event } from "./event";

function escapeText(text: string) {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

export function calendarFile(event: Event, now = new Date()) {
  const stamp = (date: string) =>
    new Date(date)
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(/\.\d{3}/, "");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Convite de Volei//Calendario//PT-BR",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${event.id}@convite.local`,
    `DTSTAMP:${stamp(now.toISOString())}`,
    `DTSTART:${stamp(event.starts_at)}`,
    `DTEND:${stamp(event.ends_at)}`,
    `X-EVENT-TIMEZONE:${event.timezone}`,
    `SUMMARY:${escapeText(`${event.name} — ${event.age} anos`)}`,
    `SEQUENCE:${event.revision - 1}`,
    `LOCATION:${escapeText(formatLocation(event).label)}`,
    `DESCRIPTION:${escapeText(`${event.welcome_message}\n${courtInstructions(event)}\n${event.shade_message}\n${event.bring_message}`)}`,
    "STATUS:CONFIRMED",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  // RFC 5545: fold at 75 UTF-8 octets without splitting accented characters.
  return (
    lines
      .map((line) => {
        const parts: string[] = [];
        let part = "";
        for (const character of line) {
          if (Buffer.byteLength(part + character, "utf8") > 75) {
            parts.push(part);
            part = " ";
          }
          part += character;
        }
        parts.push(part);
        return parts.join("\r\n");
      })
      .join("\r\n") + "\r\n"
  );
}
