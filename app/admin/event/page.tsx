import type { Metadata } from "next";
import { getEventSettings } from "@/lib/event-admin";
import { EventSettingsForm } from "./settings-form";

export const metadata: Metadata = {
  title: "Configurações do evento",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default async function EventSettingsPage() {
  const settings = await getEventSettings().catch(() => undefined);
  return (
    <main className="container organizer-page">
      <a className="text-link" href="/organizador">Lista do organizador</a>
      <h1>Configurações do evento</h1>
      {settings === undefined ? <p role="alert">Não foi possível carregar as configurações. Atualize a página para tentar novamente.</p>
        : settings === null ? <p>Acesso restrito ao organizador.</p>
        : <EventSettingsForm key={settings.event.id} event={settings.event} hasRsvps={settings.hasRsvps} />}
    </main>
  );
}
