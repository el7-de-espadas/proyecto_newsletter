import type { DateWindow, QuoteProvider } from './types.js';

export interface FxConversion {
  /** Par usado realmente, con la convención de Yahoo (p. ej. `USDCOP=X`). */
  pair: string;
  /** true si el par es el inverso y hubo que invertir el tipo. */
  inverted: boolean;
  start: number;
  end: number;
  startDate: string;
  endDate: string;
}

function pickOnOrBefore<T extends { date: string }>(points: T[], target: string): T | null {
  let found: T | null = null;
  for (const point of points) {
    if (point.date <= target) found = point;
    else break;
  }
  return found;
}

async function tryPair(
  provider: QuoteProvider,
  pair: string,
  window: DateWindow,
  inverted: boolean,
): Promise<FxConversion | null> {
  try {
    const series = await provider.getSeries({
      instrument: { id: pair, name: pair, kind: 'other', currency: 'XXX' },
      symbol: pair,
      window,
    });
    if (!series || series.points.length === 0) return null;
    const startPoint = pickOnOrBefore(series.points, window.start);
    const endPoint = pickOnOrBefore(series.points, window.end);
    if (!startPoint || !endPoint || startPoint.close <= 0 || endPoint.close <= 0) return null;
    return {
      pair,
      inverted,
      start: inverted ? 1 / startPoint.close : startPoint.close,
      end: inverted ? 1 / endPoint.close : endPoint.close,
      startDate: startPoint.date,
      endDate: endPoint.date,
    };
  } catch {
    return null;
  }
}

/**
 * Tipo de cambio entre dos monedas en los extremos de la ventana.
 * Prueba el par directo (`USDCOP=X`) y, si no existe, el inverso (`COPUSD=X`) invertido.
 * Devuelve `null` si ninguna de las dos formas está disponible: nunca se asume 1.
 */
export async function resolveFx(
  provider: QuoteProvider | undefined,
  from: string,
  to: string,
  window: DateWindow,
): Promise<FxConversion | null> {
  if (from === to) {
    return { pair: `${from}${to}`, inverted: false, start: 1, end: 1, startDate: window.start, endDate: window.end };
  }
  if (!provider) return null;

  const direct = await tryPair(provider, `${from}${to}=X`, window, false);
  if (direct) return direct;
  return tryPair(provider, `${to}${from}=X`, window, true);
}
