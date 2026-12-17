import { addDays, humanRangeLabel, type PeriodAnalysis } from '@nl/domain';

export type Window = PeriodAnalysis['window'];

/** Ventana de análisis: [fin - días, fin]. El fin lo fija el run (`--as-of`). */
export function buildWindow(end: string, days: number): Window {
  const start = addDays(end, -days);
  return { start, end, days, label: humanRangeLabel(start, end) };
}
