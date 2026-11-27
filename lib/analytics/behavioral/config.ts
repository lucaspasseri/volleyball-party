export const behavioralPath = "/admin/analytics/behavioral";
export const minimumVisitors = 5;
export const maximumReportDays = 31;
export const journeyDepths = [3, 4, 5, 6, 7, 8] as const;
export const funnelHours = [1, 24, 72, 168] as const;

export const engagement = {
  activeMs: 30_000,
  interactions: 2,
  sections: 3,
  highActiveMs: 90_000,
  highInteractions: 5,
  highSections: 5,
};
