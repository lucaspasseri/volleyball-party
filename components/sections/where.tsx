import { ExternalLink, MapPin, Waves } from "lucide-react";
import { Reveal } from "@/components/motion/reveal";
import { formatLocation, type Event } from "@/lib/event";

export function Where({ event }: { event: Event }) {
  const { label, mapsUrl, embedUrl } = formatLocation(event);
  const finalized = Boolean(event.meeting_point);
  return (
    <section
      id="onde"
      className="where section-pad"
      aria-labelledby="where-heading"
    >
      <div className="container where-grid">
        <Reveal className="map-composition">
          <div className="map-frame">
            <div className="map-top">
              <span className="eyebrow">
                {finalized
                  ? "NOSSO PONTO DE ENCONTRO"
                  : `MAPA GERAL · ${event.location_name.toUpperCase()}`}
              </span>
              <MapPin size={17} />
            </div>
            <iframe
              title={
                finalized
                  ? "Mapa do ponto de encontro"
                  : `Mapa geral de ${event.location_name} — ponto exato ainda não definido`
              }
              src={embedUrl}
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              allowFullScreen
            />
            <div className="map-caption">
              <Waves size={20} />
              <span>
                {finalized
                  ? event.meeting_point
                  : "O endereço é a praia. O cantinho, a gente já te conta."}
              </span>
            </div>
          </div>
          <div className="map-sticker" aria-hidden="true">
            PÉ NA AREIA <span>♡</span>
          </div>
        </Reveal>
        <Reveal className="where-copy" delay={0.12}>
          <p className="eyebrow">NOSSO PONTO DE ENCONTRO</p>
          <h2 id="where-heading">
            Onde<span>?</span>
          </h2>
          <p className="section-lead">Nos vemos na areia.</p>
          <p className="location-name">
            <MapPin size={21} />
            {event.location_name}
          </p>
          <p className="body-copy">{label}</p>
          {!finalized && (
            <div className="location-notice">
              <span className="notice-star" aria-hidden="true">
                ✳
              </span>
              <p>
                Estamos escolhendo nosso cantinho na areia. O ponto exato será
                anunciado aqui. Por enquanto, o mapa mostra a região de
                {event.location_name}.
              </p>
            </div>
          )}
          <a
            href={mapsUrl}
            data-analytics-link="map"
            target="_blank"
            rel="noreferrer"
            className="button button-outline"
          >
            Abrir no Google Maps <ExternalLink size={17} />
          </a>
        </Reveal>
      </div>
    </section>
  );
}
