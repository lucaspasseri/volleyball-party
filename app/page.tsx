import { Navigation } from "@/components/ui/navigation";
import { AnalyticsPreferences } from "@/components/ui/analytics-preferences";
import { Hero } from "@/components/sections/hero";
import { When } from "@/components/sections/when";
import { Where } from "@/components/sections/where";
import { How } from "@/components/sections/how";
import { Rsvp } from "@/components/sections/rsvp";
import { Expectations } from "@/components/sections/expectations";
import { Volleyball } from "@/components/illustrations/beach";
import { formatEvent } from "@/lib/event";
import { getActiveEvent } from "@/lib/event-server";
import { invitationMetadata } from "@/lib/event-metadata";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const event = await getActiveEvent().catch(() => null);
  return event ? invitationMetadata(event) : { title: "Convite indisponível" };
}

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ auth?: string }>;
}) {
  const [{ auth }, event] = await Promise.all([searchParams, getActiveEvent().catch(() => null)]);
  if (!event) return <main className="container section-pad"><h1>Convite indisponível</h1><p>Tente novamente em alguns instantes.</p></main>;
  const authNotice =
    auth === "canceled"
      ? "Tudo bem! A entrada foi cancelada. Quando quiser, tente de novo."
      : auth === "error"
        ? "Não conseguimos concluir sua entrada. Tente com Google novamente."
        : undefined;
  return (
    <>
      <a className="skip-link" href="#conteudo">
        Pular para o conteúdo
      </a>
      <Navigation name={event.name} eventId={event.id} />
      <main id="conteudo" tabIndex={-1} className="isolate min-w-0">
        <Hero name={event.name} age={event.age} location={event.location_name} city={event.city} schedule={formatEvent(event)} />
        <When event={event} />
        <Where event={event} />
        <How event={event} />
        <Rsvp key={event.id} event={event} authNotice={authNotice} />
        <Expectations event={event} />
      </main>
      <footer className="footer container">
        <a href="#inicio" data-analytics-link="inicio" className="footer-brand">
          <Volleyball /> {event.name.toUpperCase()}
        </a>
        <p>FEITO DE SOL, SAL E BOAS COMPANHIAS.</p>
        <span>
          {formatEvent(event).numericDate} · {event.location_name.toUpperCase()}
        </span>
      </footer>
      <div className="container analytics-footer">
        <AnalyticsPreferences key={event.id} eventId={event.id} />
      </div>
    </>
  );
}
