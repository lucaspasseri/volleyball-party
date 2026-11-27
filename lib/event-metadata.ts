import type { Metadata } from "next";
import { formatEvent, formatLocation, type Event } from "./event";

export function invitationMetadata(event: Event): Metadata {
  const { compactDate, dateLabel, startHour } = formatEvent(event);
  const { region } = formatLocation(event);
  const description = `${dateLabel} · ${startHour} · ${region}. Bora comemorar os ${event.age} anos de ${event.organizer_name} com o pé na areia?`;
  const image = {
    url: `/opengraph-image?event=${event.id}&v=${event.revision}`,
    alt: `${event.name} — ${event.age} anos. ${dateLabel}, às ${startHour}, em ${region}.`,
    width: 1200,
    height: 630,
  };
  return {
    title: `${event.name} — ${event.age} verões, uma festa na areia`,
    description,
    applicationName: event.name,
    openGraph: { title: `${event.name} — Você está convidado!`, description, locale: "pt_BR", type: "website", images: [image] },
    twitter: {
      card: "summary_large_image",
      title: event.name,
      description: `${event.age} verões, uma festa na areia. ${compactDate} · ${region}.`,
      images: [image],
    },
  };
}
