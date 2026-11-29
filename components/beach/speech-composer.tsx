"use client";

import { useCallback, useId, useRef } from "react";
import { AnimatePresence } from "motion/react";
import { speechMessageLength, speechMessageLimit, speechMessageError } from "@/lib/speech-message";
import { SpeechBubble } from "./speech-bubble";

export function SpeechComposer({ value, preview, disabled, focus, onChange }: {
  value: string;
  preview: string | null | undefined;
  disabled: boolean;
  focus: boolean;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const attachInput = useCallback((input: HTMLInputElement | null) => {
    field.current = input;
    if (focus) input?.focus();
  }, [focus]);
  return (
    <div className="speech-composer">
      <div className="speech-composer-field">
        <label htmlFor={id}>O que seu personagem está dizendo?</label>
        <input
          ref={attachInput}
          type="text"
          id={id}
          value={value}
          placeholder="Adicione uma mensagem (opcional)"
          disabled={disabled}
          aria-invalid={preview === undefined}
          aria-describedby={preview === undefined ? `${id}-error ${id}-count` : `${id}-count`}
          onChange={(event) => onChange(event.target.value)}
        />
        <div className="speech-composer-tools">
          {value && (
            <button type="button" disabled={disabled} onClick={() => {
              onChange("");
              field.current?.focus();
            }}>
              Remover mensagem
            </button>
          )}
          <small id={`${id}-count`}>{speechMessageLength(value.trim())}/{speechMessageLimit}</small>
        </div>
        {preview === undefined && <p id={`${id}-error`}>{speechMessageError}</p>}
      </div>
      <AnimatePresence>
        {preview && <SpeechBubble message={preview} />}
      </AnimatePresence>
    </div>
  );
}
