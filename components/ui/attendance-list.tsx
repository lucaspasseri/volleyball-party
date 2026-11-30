"use client";

import { motion, useReducedMotion } from "motion/react";
import { ChevronDown, Users, Volleyball } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { getAnalyticsPreference, trackEventFor } from "@/lib/analytics/client";
import { useExposure } from "@/lib/analytics/exposure";
import {
  publicAttendanceSchema,
  safeAvatarUrl,
  type AttendanceSummary,
  type PublicAttendance,
} from "@/lib/rsvp";

export function AttendanceList({
  eventId,
  attendance,
  configured,
  rsvpRevision,
}: {
  eventId: string;
  attendance: AttendanceSummary | null;
  configured: boolean;
  rsvpRevision?: string;
}) {
  const container = useRef<HTMLDivElement>(null);
  const request = useRef<AbortController | null>(null);
  const deliberate = useRef(false);
  const [attempt, setAttempt] = useState(0);
  const [snapshot, setSnapshot] = useState<{
    attempt: number;
    revision: string;
    data: PublicAttendance | null;
  } | null>(null);
  const [freshSummary, setFreshSummary] = useState<{ revision: string; counts: AttendanceSummary } | null>(null);
  const reduced = useReducedMotion();
  const trackAttendanceView = useCallback(() => trackEventFor(eventId, "confirmation_list_viewed", {}), [eventId]);
  useExposure(container, trackAttendanceView);

  const revision = [rsvpRevision, attendance?.going, attendance?.companions, attendance?.maybe].join(":");
  const current = snapshot?.revision === revision ? snapshot : null;
  const response = attempt > 0 && current?.attempt === attempt ? current : null;
  const details = response?.data;
  const summary = freshSummary?.revision === revision ? freshSummary.counts : attendance;
  const loading = attempt > 0 && !response;
  const failed = Boolean(response && !details);
  const canOpen = Boolean(summary?.going || attempt);

  useEffect(() => {
    if (attempt === 0) return;
    const controller = new AbortController();
    request.current = controller;
    let timedOut = false;
    const timeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 8000);

    async function load() {
      try {
        const result = await fetch("/api/attendance", { cache: "no-store", signal: controller.signal, headers: { "x-event-id": eventId } });
        if (!result.ok) throw new Error("Attendance unavailable");
        const data = publicAttendanceSchema.parse(await result.json());
        if (controller.signal.aborted || request.current !== controller) return;
        if (deliberate.current) trackEventFor(eventId, "confirmation_list_revealed", { confirmedGuests: data.going });
        const { going, maybe, companions } = data;
        setFreshSummary({ revision, counts: { going, maybe, companions } });
        setSnapshot({ attempt, revision, data });
      } catch {
        if (request.current !== controller) return;
        if (controller.signal.aborted && !timedOut) return;
        if (deliberate.current) trackEventFor(eventId, "confirmation_list_load_failed", {});
        setSnapshot({ attempt, revision, data: null });
      } finally {
        if (request.current === controller) {
          request.current = null;
          deliberate.current = false;
        }
        window.clearTimeout(timeout);
      }
    }
    void load();
    return () => {
      controller.abort();
      if (request.current === controller) request.current = null;
      window.clearTimeout(timeout);
    };
  }, [attempt, eventId, revision]);

  function toggle() {
    if (details || loading) {
      const controller = request.current;
      request.current = null;
      controller?.abort();
      if (details) trackEventFor(eventId, "confirmation_list_hidden", {});
      deliberate.current = false;
      // Keep fresh counts after closing while releasing the list itself.
      setSnapshot(null);
      setAttempt(0);
    } else {
      deliberate.current = getAnalyticsPreference() === "allow";
      setAttempt(previous => previous + 1);
    }
  }

  return (
    <div className="attendance-list" ref={container} role="group" aria-labelledby="attendance-heading">
      <div className="attendance-list-heading">
        <Users size={22} aria-hidden="true" />
        <h3 id="attendance-heading">A turma tá chegando</h3>
      </div>
      {summary ? (
        <>
          <p className="attendance-count" aria-live="polite">
            <strong>{summary.going}</strong>{" "}
            {summary.going === 1 ? "pessoa confirmada" : "pessoas confirmadas"}
          </p>
          <p className="attendance-meta">
            + {summary.companions} acompanhantes · {summary.maybe} talvez
          </p>
          {attendance?.going || canOpen ? (
            <div className="attendance-board" data-expanded={Boolean(details)}>
              {canOpen && (
                <button
                  className="attendance-toggle"
                  type="button"
                  aria-expanded={Boolean(details)}
                  aria-controls="attendance-guests"
                  onClick={toggle}
                >
                  {details ? "Esconder a lista" : loading ? "Cancelar abertura" : failed ? "Tentar abrir de novo" : "Descubra quem já confirmou presença!"}
                  <ChevronDown size={18} aria-hidden="true" />
                </button>
              )}
              <div
                id="attendance-guests"
                className="attendance-panel"
                role="region"
                aria-label="Lista pública de presenças"
                tabIndex={details?.guests.length ? 0 : undefined}
                hidden={!details}
              >
                {details && (
                  <motion.div
                    initial={reduced ? false : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: reduced ? 0 : 0.24 }}
                  >
                    {details.guests.length ? (
                      <ul className="guest-chips">
                        {details.guests.map((guest, index) => {
                          const avatar = safeAvatarUrl(guest.avatar_url);
                          return (
                            <li key={`${guest.display_name}-${index}`}>
                              {avatar ? (
                                // Avatars are external user URLs; direct loading preserves the no-referrer policy.
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={avatar} width={32} height={32} alt="" loading="lazy" referrerPolicy="no-referrer" />
                              ) : (
                                <span className="guest-initial" aria-hidden="true">{guest.display_name.slice(0, 1)}</span>
                              )}
                              <span>{guest.display_name}</span>
                            </li>
                          );
                        })}
                      </ul>
                    ) : (
                      <p className="attendance-meta">
                        {details.going
                          ? "Por enquanto, ninguém compartilhou o nome na lista pública."
                          : "Ninguém confirmou presença ainda."}
                      </p>
                    )}
                  </motion.div>
                )}
              </div>
              {!details && (
                <div className="attendance-cover" data-empty={!canOpen}>
                  {!canOpen ? (
                    <p>Ninguém confirmou presença ainda.</p>
                  ) : loading ? (
                    <p role="status">Abrindo a lista da turma…</p>
                  ) : failed ? (
                    <p role="alert">A lista fez uma pausa. Tente de novo.</p>
                  ) : (
                    <Volleyball size={38} strokeWidth={1.5} aria-hidden="true" />
                  )}
                </div>
              )}
            </div>
          ) : (
            <p className="attendance-meta">Ninguém confirmou presença ainda.</p>
          )}
          <p className="attendance-meta">
            Só aparece aqui quem marcou “Vou” e permitiu compartilhar o nome.
            A contagem inclui confirmações privadas.
          </p>
        </>
      ) : (
        <p className="attendance-meta">
          {configured
            ? "Não conseguimos carregar as confirmações agora. Recarregue para tentar de novo."
            : "A turma vai aparecer por aqui quando as confirmações abrirem."}
        </p>
      )}
    </div>
  );
}
