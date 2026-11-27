import { PartyPopper } from "lucide-react";
import { Reveal } from "@/components/motion/reveal";
import { Volleyball } from "@/components/illustrations/beach";
import { getAttendanceSummary, getRsvpView } from "@/lib/rsvp-data";
import { AttendanceList } from "@/components/ui/attendance-list";
import { RsvpExperience } from "@/components/ui/rsvp-experience";
import { Suspense } from "react";
import { acceptsRsvp, type Event } from "@/lib/event";

async function RsvpForm({ event, authNotice }: { event: Event; authNotice?: string }) {
  const [view, attendance] = await Promise.all([getRsvpView(event.id), getAttendanceSummary(event.id)]);
  return (
    <>
      <RsvpExperience eventId={event.id} view={view} authNotice={authNotice} accepting={acceptsRsvp(event)} />
      <AttendanceList eventId={event.id} attendance={attendance} configured={view.configured} rsvpRevision={view.rsvp?.updated_at} />
    </>
  );
}

export function Rsvp({ event, authNotice }: { event: Event; authNotice?: string }) {
  return (
    <section
      id="presenca"
      className="rsvp section-pad"
      aria-labelledby="rsvp-heading"
    >
      <div className="container rsvp-grid">
        <Reveal className="rsvp-copy">
          <p className="eyebrow">A FESTA SÓ FICA COMPLETA COM VOCÊ</p>
          <h2 id="rsvp-heading">
            Confirme
            <br />
            sua <span>presença!</span>
          </h2>
          <p className="section-lead">
            Bora fazer parte
            <br />
            desse dia?
          </p>
          <p className="body-copy">
            Já separa a roupa de praia. Conta se você vem e deixa o resto com a
            gente. Pode mudar de ideia depois!
          </p>
          <div className="rsvp-note">
            <PartyPopper size={23} />
            <p>
              Uma turma querida.
              <br />
              Um dia pra guardar.
            </p>
          </div>
          <Volleyball className="rsvp-ball" />
        </Reveal>
        <Reveal className="rsvp-form-wrap" delay={0.12}>
          <Suspense
            fallback={
              <div className="rsvp-form" role="status">
                Preparando seu lugar ao sol…
              </div>
            }
          >
            <RsvpForm event={event} authNotice={authNotice} />
          </Suspense>
        </Reveal>
      </div>
    </section>
  );
}
