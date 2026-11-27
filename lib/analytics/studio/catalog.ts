export const studioPath = "/admin/analytics/data";
export const exportPath = "/api/analytics/export";
export const metricVersion = "goal-6";
export const datasetVersion = 2;

export const datasets = {
  daily: { label: "Atividade diária", grain: "Um evento do convite e dia com atividade", maxDays: 366, refresh: "Publicação do pipeline" },
  sections: { label: "Engajamento por seção", grain: "Uma seção no período para o evento do convite", maxDays: 366, refresh: "Na consulta" },
  funnel: { label: "Etapas do funil de RSVP", grain: "Uma etapa no período para o evento do convite", maxDays: 31, refresh: "Na consulta" },
  cells: { label: "Densidade espacial", grain: "Uma célula por camada, cena, período e evento do convite", maxDays: 366, refresh: "Na consulta" },
} as const;

export const templates = {
  engagement: { label: "Engajamento geral", maxDays: 366 },
  conversion: { label: "Conversão de RSVP", maxDays: 31 },
  spatial: { label: "Praia e figurinhas", maxDays: 366 },
  lifecycle: { label: "Evolução do convite", maxDays: 366 },
} as const;

type Node = {
  id: string;
  label: string;
  layer: "Bronze" | "Silver" | "Gold" | "Consumo";
  grain: string;
  description: string;
  measures: string;
  refresh: string;
  sources: readonly string[];
  dataset?: keyof typeof datasets;
};

export const lineage: readonly Node[] = [
  { id: "events", label: "Eventos aceitos", layer: "Bronze", grain: "Um ID de evento aceito",
    description: "Registro de eventos com consentimento e conclusão de RSVP atribuível.", measures: "Tipo, seção, versão, ocorrência e recebimento",
    refresh: "Gravação e retenção na origem", sources: [] },
  { id: "event-fact", label: "Fato de eventos", layer: "Silver", grain: "Um evento no calendário suportado",
    description: "Projeção SQL dos eventos retidos para o resumo e a série diária.", measures: "Dia de São Paulo, chaves e atividade por versão",
    refresh: "Na consulta", sources: ["events"] },
  { id: "behavior", label: "Coorte observada", layer: "Silver", grain: "Um par navegador e sessão elegível por evento do convite",
    description: "Projeção ordenada e reconstrução por inatividade, com limites de volume e janela.", measures: "Sequência, alcance, atividade e cobertura",
    refresh: "Na consulta", sources: ["events"] },
  { id: "daily", label: datasets.daily.label, layer: "Gold", grain: datasets.daily.grain,
    description: "Série publicada para a visão geral e a exportação diária.", measures: "Eventos por tipo, visitantes, sessões e visitantes que interagiram",
    refresh: datasets.daily.refresh, sources: ["event-fact"], dataset: "daily" },
  { id: "sections", label: datasets.sections.label, layer: "Gold", grain: datasets.sections.grain,
    description: "Resumo do painel sob a mesma definição de exposição e atribuição de cliques.", measures: "Seção, exposições, cliques e sessões engajadas",
    refresh: datasets.sections.refresh, sources: ["event-fact"], dataset: "sections" },
  { id: "funnel", label: datasets.funnel.label, layer: "Gold", grain: datasets.funnel.grain,
    description: "Funil fechado e ordenado, com proteção de pequenas coortes.", measures: "Etapa, alcance, conversão e abandono",
    refresh: datasets.funnel.refresh, sources: ["behavior"], dataset: "funnel" },
  { id: "cells", label: datasets.cells.label, layer: "Gold", grain: datasets.cells.grain,
    description: "Grade de 24 × 16 com camadas protegidas pelo mart espacial.", measures: "Cena, camada, linha, coluna e contagem",
    refresh: datasets.cells.refresh, sources: ["events"], dataset: "cells" },
  { id: "reports", label: "Painéis e relatórios", layer: "Consumo", grain: "Um recorte por modelo e parâmetros",
    description: "Painéis e relatórios de engajamento, conversão, praia e evolução.", measures: "Métricas agregadas e observação da origem",
    refresh: "Sob demanda", sources: ["daily", "sections", "funnel", "cells"] },
  { id: "exports", label: "Arquivos CSV e JSON", layer: "Consumo", grain: "Uma geração por solicitação",
    description: "Arquivos agregados para planilhas e ferramentas de análise.", measures: "Colunas estáveis, filtros, versão e hash",
    refresh: "Sob demanda", sources: ["daily", "sections", "funnel", "cells", "reports"] },
];
