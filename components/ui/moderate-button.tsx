"use client";
import { useState, useTransition } from "react";
import { moderateRsvp, removeStickerMessage } from "@/app/actions/organizer";

export function ModerateButton({
  eventId,
  id,
  hidden,
  stickerMessage,
}: {
  eventId: string;
  id: string;
  hidden: boolean;
  stickerMessage?: string | null;
}) {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState("");
  function submit(removeMessage = false) {
    startTransition(async () => {
      try {
        const result = removeMessage && stickerMessage
          ? await removeStickerMessage({ eventId, id, message: stickerMessage })
          : await moderateRsvp({ eventId, id, hidden: !hidden });
        setMessage(result.message);
      } catch {
        setMessage("Falha de conexão. Tente novamente.");
      }
    });
  }
  return (
    <>
      <button
        className="button button-small button-outline"
        disabled={pending}
        onClick={() => submit()}
      >
        {pending ? "Salvando…" : hidden ? "Restaurar" : "Ocultar"}
      </button>
      {stickerMessage && (
        <button
          className="button button-small button-outline"
          disabled={pending}
          onClick={() => submit(true)}
        >
          Remover mensagem da figurinha
        </button>
      )}
      <p role="status">{message}</p>
    </>
  );
}
