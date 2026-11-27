"use client";

import Link from "next/link";
import { useState, useSyncExternalStore, useTransition, type FormEvent } from "react";
import { saveEventSettings } from "@/app/actions/event";
import { eventDetailsChanged, parseEventSettings, type Event } from "@/lib/event";
import { eventSettingsInput, eventSettingsValues, type EventSettingsValues } from "@/lib/event-settings";
import styles from "./settings.module.css";

type SettingsField = {
  key: Exclude<keyof EventSettingsValues, "rsvp_enabled">;
  label: string;
  type?: string;
  min?: number;
  max?: number;
  step?: string;
  optional?: boolean;
  multiline?: boolean;
};

const groups: { title: string; fields: SettingsField[] }[] = [
  { title: "Convite", fields: [
    { key: "name", label: "Nome do evento", max: 80 },
    { key: "organizer_name", label: "Nome do aniversariante", max: 60 },
    { key: "age", label: "Idade", type: "number", min: 1, max: 150 },
    { key: "welcome_message", label: "Mensagem do convite", max: 500, multiline: true },
  ] },
  { title: "Data e horário", fields: [
    { key: "starts_at", label: "Data e hora de início", type: "datetime-local" },
    { key: "ends_at", label: "Data e hora de término", type: "datetime-local" },
    { key: "timezone", label: "Fuso horário IANA", max: 80 },
  ] },
  { title: "Local", fields: [
    { key: "location_name", label: "Nome do local", max: 100 },
    { key: "city", label: "Cidade", max: 100 },
    { key: "meeting_point", label: "Ponto de encontro", max: 160, optional: true },
    { key: "nearby_reference", label: "Referência próxima", max: 160, optional: true },
    { key: "latitude", label: "Latitude", type: "number", min: -90, max: 90, step: "any", optional: true },
    { key: "longitude", label: "Longitude", type: "number", min: -180, max: 180, step: "any", optional: true },
  ] },
  { title: "Informações práticas", fields: [
    { key: "court_count", label: "Quadras reservadas", type: "number", min: 0, max: 20 },
    { key: "shade_message", label: "Sombra e hidratação", max: 500, multiline: true },
    { key: "bring_message", label: "O que levar", max: 500, multiline: true },
  ] },
  { title: "Confirmações", fields: [
    { key: "rsvp_deadline", label: "Prazo para confirmar", type: "datetime-local", optional: true },
  ] },
];

const messages = {
  saved: "Configurações salvas. O convite já foi atualizado.",
  invalid: "Confira os campos destacados.",
  conflict: "A configuração mudou em outra sessão. Atualize a página para abrir a versão mais recente.",
  forbidden: "Acesso restrito ao organizador.",
  unavailable: "Não foi possível salvar agora. Seus campos continuam aqui para tentar novamente.",
  acknowledge: "Revise o aviso sobre as confirmações existentes antes de salvar.",
};

const subscribeToHydration = () => () => {};

export function EventSettingsForm({ event, hasRsvps }: { event: Event; hasRsvps: boolean }) {
  const ready = useSyncExternalStore(subscribeToHydration, () => true, () => false);
  const [saved, setSaved] = useState(event);
  const [values, setValues] = useState(() => eventSettingsValues(event));
  const [feedback, setFeedback] = useState<keyof typeof messages>();
  const [errors, setErrors] = useState<Partial<Record<keyof EventSettingsValues, string[]>>>({});
  const [acknowledged, setAcknowledged] = useState(false);
  const [pending, startTransition] = useTransition();
  const dirty = JSON.stringify(values) !== JSON.stringify(eventSettingsValues(saved));
  const parsed = dirty && parseEventSettings(eventSettingsInput(values), saved);
  const warning = feedback === "acknowledge" || Boolean(hasRsvps && parsed && parsed.success && eventDetailsChanged(saved, parsed.data));

  function update<K extends keyof EventSettingsValues>(key: K, value: EventSettingsValues[K]) {
    setValues(current => ({ ...current, [key]: value }));
    setErrors(current => ({ ...current, [key]: undefined }));
    if (feedback !== "acknowledge" && feedback !== "conflict") setFeedback(undefined);
    setAcknowledged(false);
  }

  function reset() {
    setValues(eventSettingsValues(saved));
    setErrors({});
    setFeedback(undefined);
    setAcknowledged(false);
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending || !dirty || (warning && !acknowledged)) return;
    setErrors({});
    startTransition(async () => {
      try {
        const result = await saveEventSettings({ id: saved.id, revision: saved.revision }, values, acknowledged);
        setFeedback(result.status);
        if (result.status === "invalid") setErrors(result.fields);
        if (result.status === "saved") {
          setSaved(result.event);
          setValues(eventSettingsValues(result.event));
          setAcknowledged(false);
        }
      } catch {
        setFeedback("unavailable");
      }
    });
  }

  return (
    <form onSubmit={submit} className={styles.form} aria-busy={!ready || pending}>
      {groups.map(({ title, fields }) => (
        <fieldset key={title} disabled={!ready || pending} className={styles.group}>
          <legend>{title}</legend>
          {title === "Local" && <p className={styles.hint}>Ao mudar de local, revise também as coordenadas usadas no mapa e na previsão do tempo.</p>}
          <div className={styles.grid}>
            {title === "Confirmações" && <label className={styles.check}>
              <input type="checkbox" checked={values.rsvp_enabled} onChange={e => update("rsvp_enabled", e.target.checked)} />
              Aceitar novas confirmações
            </label>}
            {fields.map(({ key, label, type, min, max, step, optional, multiline }) => {
              const error = errors[key]?.[0];
              const props = {
                id: key, value: values[key], required: !optional,
                onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => update(key, e.target.value),
                "aria-invalid": Boolean(error), "aria-describedby": error ? `event-error-${key}` : undefined,
              };
              return <div key={key} className={multiline ? styles.wide : undefined}>
                <label htmlFor={key}>{label}{optional && <small> (opcional)</small>}</label>
                {multiline ? <textarea {...props} maxLength={max} rows={2} />
                  : <input {...props} type={type ?? "text"} min={min} max={type === "number" ? max : undefined}
                      maxLength={type ? undefined : max} step={step} />}
                {error && <p id={`event-error-${key}`} className="field-error">{error}</p>}
              </div>;
            })}
          </div>
        </fieldset>
      ))}
      {warning && <div className={styles.warning}>
        <p>As confirmações existentes serão preservadas. Pode ser necessário avisar os convidados. Arquivos de calendário já baixados podem continuar mostrando os dados anteriores.</p>
        <label className={styles.check}>
          <input type="checkbox" checked={acknowledged} onChange={e => setAcknowledged(e.target.checked)} disabled={pending} />
          Entendi. Quero salvar a alteração.
        </label>
      </div>}
      <div className="organizer-toolbar">
        <button className="button button-coral" disabled={pending || !dirty || (warning && !acknowledged) || feedback === "conflict"}>
          {pending ? "Salvando…" : "Salvar configurações"}
        </button>
        <button className="button button-outline" type="button" disabled={pending || !dirty} onClick={reset}>
          Descartar alterações
        </button>
        <Link className="text-link" href="/" prefetch={false}>Abrir convite</Link>
      </div>
      <p role="status">{!ready ? "Preparando formulário…" : pending ? "Salvando configurações…" : feedback && messages[feedback]}</p>
    </form>
  );
}
