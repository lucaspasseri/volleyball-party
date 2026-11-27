import { number, percent, duration } from "./presentation";
import { reportEventNames, type AnalyticsReport, type ReportEventName } from "./contract";

export const eventLabels = {
  page_viewed: "Visualizações da página",
  session_activity: "Amostras de atividade",
  section_revisited: "Retornos à seção",
  calendar_clicked: "Cliques no calendário",
  map_clicked: "Cliques no mapa",
  section_viewed: "Exposições a seções",
  navigation_clicked: "Cliques de navegação",
  confirmation_list_viewed: "Exposições à lista",
  confirmation_list_revealed: "Revelações da lista",
  confirmation_list_hidden: "Ocultações da lista",
  confirmation_list_load_failed: "Falhas ao carregar a lista",
  rsvp_section_viewed: "Exposições ao formulário",
  rsvp_started: "Inícios de RSVP",
  rsvp_submitted: "Envios do formulário",
  rsvp_failed: "Falhas de RSVP",
  rsvp_completed: "RSVPs rastreados",
  playground_viewed: "Exposições à praia",
  sticker_picker_opened: "Aberturas do seletor",
  sticker_selected: "Seleções de figurinhas",
  sticker_placed: "Colocações concluídas",
  sticker_repositioned: "Reposicionamentos concluídos",
  sticker_removed: "Remoções concluídas",
} satisfies Record<ReportEventName, string>;

export const ratio = (numerator: number, denominator: number) => denominator > 0 ? numerator / denominator : null;

export function calculateMetrics(report: AnalyticsReport) {
  const { overview, guestList, playground } = report;
  const listRate = ratio(guestList.exposedAndRevealed, guestList.exposed);
  const playgroundRate = ratio(playground.participants, playground.visitors);
  const rsvpRate = ratio(overview.converted, overview.conversionVisitors);
  const unrevealed = guestList.exposed - guestList.exposedAndRevealed;

  return {
    listRate, playgroundRate, rsvpRate, unrevealed,
    activeSeconds: ratio(overview.seconds, overview.sampled),
    revealedConversion: ratio(guestList.revealedConverted, guestList.revealed),
    unrevealedConversion: ratio(guestList.unrevealedConverted, unrevealed),
    events: reportEventNames.options.map((name) => ({
      name, label: eventLabels[name], value: report.eventCounts[name] ?? 0,
    })),
  };
}

export function overviewCards(report: AnalyticsReport, metrics: ReturnType<typeof calculateMetrics>) {
  const { overview, guestList, playground, eventCounts } = report;
  return [
    { label: "Visualizações da página", value: number(eventCounts.page_viewed ?? 0), detail: "Eventos de abertura do convite." },
    { label: "Visitantes rastreados", value: number(overview.visitors), detail: "Identificadores de navegador com evento." },
    { label: "Sessões rastreadas", value: number(overview.sessions), detail: "Sessões distintas com evento no recorte." },
    { label: "Visitantes recorrentes", value: number(overview.returning), detail: "Visitantes com duas ou mais sessões no recorte." },
    { label: "Tempo ativo médio", value: duration(metrics.activeSeconds), detail: `${number(overview.sampled)} de ${number(overview.sessions)} sessões com amostra.` },
    { label: "RSVPs rastreados", value: number(eventCounts.rsvp_completed ?? 0), detail: "Eventos de resposta salva com consentimento." },
    { label: "Conversão de RSVP", value: percent(metrics.rsvpRate), detail: `${number(overview.converted)} de ${number(overview.conversionVisitors)} navegadores com atividade no convite.` },
    { label: "Revelação da lista", value: percent(metrics.listRate), detail: `${number(guestList.exposedAndRevealed)} de ${number(guestList.exposed)} visitantes expostos.` },
    { label: "Participação na praia", value: percent(metrics.playgroundRate), detail: `${number(playground.participants)} de ${number(playground.visitors)} visitantes expostos.` },
  ];
}
