"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import {
  getAnalyticsPreference,
  setAnalyticsPreference,
  startInvitationAnalytics,
  subscribeAnalyticsPreference,
} from "@/lib/analytics/client";
import type { AnalyticsPreference } from "@/lib/analytics/identity";

export function AnalyticsPreferences({ eventId }: { eventId: string }) {
  const preference = useSyncExternalStore(
    subscribeAnalyticsPreference, getAnalyticsPreference, () => null,
  );
  const [saveFailed, setSaveFailed] = useState(false);
  useEffect(() => startInvitationAnalytics(eventId), [eventId]);

  function update(choice: AnalyticsPreference) {
    setSaveFailed(!setAnalyticsPreference(choice));
  }

  return (
    <details className="analytics-preferences">
      <summary>Privacidade e métricas</summary>
      <p>
        Com sua permissão, usamos um identificador do navegador para medir visitas,
        tempo de uso e respostas concluídas e melhorar o convite. Seus dados do
        formulário ficam fora dessas métricas, que guardamos por tempo limitado.
        Você pode mudar sua escolha aqui a qualquer momento.
      </p>
      <div className="analytics-preferences-actions">
        <button className="analytics-preferences-button" type="button" onClick={() => update("allow")}>
          Permitir métricas
        </button>
        <button className="analytics-preferences-button" type="button" onClick={() => update("deny")}>
          Não permitir métricas
        </button>
      </div>
      <p role="status">
        {saveFailed
          ? "Seu navegador não salvou a escolha. Tente novamente."
          : preference === "allow" ? "Métricas ativadas." : "Métricas desativadas."}
      </p>
    </details>
  );
}
