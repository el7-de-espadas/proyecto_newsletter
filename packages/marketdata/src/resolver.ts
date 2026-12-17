import {
  round,
  type Holding,
  type Instrument,
  type PriceQuality,
  type ResolvedQuote,
} from '@nl/domain';
import { resolveFx, type FxConversion } from './fx.js';
import type { DateWindow, PriceSeries, ProviderStat, QuoteProvider } from './types.js';

export interface ResolverOptions {
  providers: QuoteProvider[];
  /** id o símbolo -> símbolo del proveedor; `null` = no buscar (queda como no resuelto). */
  symbolMap: Record<string, string | null>;
  baseCurrency: string;
  window: DateWindow;
  /** Proveedor para pares de divisa (`EURUSD=X`). */
  fxProvider?: QuoteProvider | undefined;
  onWarning?: (message: string) => void;
}

export interface ResolveResult {
  quotes: ResolvedQuote[];
  stats: ProviderStat[];
  warnings: string[];
}

const QUALITY_RANK: Record<PriceQuality, number> = { high: 3, medium: 2, low: 1 };

function worst(a: PriceQuality, b: PriceQuality): PriceQuality {
  return QUALITY_RANK[a] <= QUALITY_RANK[b] ? a : b;
}

function pickOnOrBefore(points: { date: string; close: number }[], target: string) {
  let found: { date: string; close: number } | null = null;
  for (const point of points) {
    if (point.date <= target) found = point;
    else break;
  }
  return found;
}

export function resolveSymbol(instrument: Instrument, symbolMap: Record<string, string | null>): string | null {
  const candidates = [instrument.id, instrument.id.toUpperCase()];
  if (instrument.symbol) candidates.push(instrument.symbol, instrument.symbol.toUpperCase());
  for (const key of candidates) {
    if (Object.prototype.hasOwnProperty.call(symbolMap, key)) return symbolMap[key] ?? null;
  }
  return instrument.symbol ?? null;
}

/**
 * Resuelve precio de inicio y fin de ventana por holding.
 * Nunca lanza por un instrumento: devuelve `unresolved`/`fx-missing` con el motivo.
 */
export async function resolveQuotes(holdings: Holding[], options: ResolverOptions): Promise<ResolveResult> {
  const stats = new Map<string, ProviderStat>();
  const warnings: string[] = [];

  const statFor = (name: string): ProviderStat => {
    const existing = stats.get(name);
    if (existing) return existing;
    const fresh: ProviderStat = { name, quotes: 0, errors: 0 };
    stats.set(name, fresh);
    return fresh;
  };
  for (const provider of options.providers) statFor(provider.name);
  if (options.fxProvider) statFor(options.fxProvider.name);

  const fxCache = new Map<string, FxConversion | null>();

  const getFx = async (from: string, to: string): Promise<FxConversion | null> => {
    const key = `${from}${to}`;
    const cached = fxCache.get(key);
    if (cached !== undefined) return cached;

    const conversion = await resolveFx(options.fxProvider, from, to, options.window);
    if (conversion && options.fxProvider) statFor(options.fxProvider.name).quotes += 1;
    fxCache.set(key, conversion);
    return conversion;
  };

  const quotes: ResolvedQuote[] = [];

  for (const holding of holdings) {
    const instrument = holding.instrument;
    const notes: string[] = [];

    // La liquidez no tiene precio de mercado: vale lo que dice el sheet y su retorno es 0.
    if (instrument.kind === 'cash') {
      const price = holding.unitPrice ?? (holding.quantity > 0 ? holding.value / holding.quantity : 0);
      quotes.push({
        instrumentId: instrument.id,
        status: 'resolved',
        startPrice: price,
        endPrice: price,
        startDate: options.window.start,
        endDate: options.window.end,
        periodReturnPct: 0,
        currency: instrument.currency,
        source: 'sheet',
        quality: 'high',
        notes: ['Posición de liquidez: sin precio de mercado, retorno 0 por definición'],
      });
      continue;
    }

    const symbol = resolveSymbol(instrument, options.symbolMap);
    if (!symbol) {
      quotes.push({
        instrumentId: instrument.id,
        status: 'unresolved',
        currency: instrument.currency,
        notes: ['Sin símbolo: el instrumento no tiene ticker y no está en symbol-map.json'],
      });
      continue;
    }

    let series: PriceSeries | null = null;
    let sourceForQuote: string | null = null;
    const query = { instrument, symbol, window: options.window };

    for (const provider of options.providers) {
      if (!provider.supports(query)) continue;
      const stat = statFor(provider.name);
      try {
        const candidate = await provider.getSeries(query);
        if (candidate && candidate.points.length > 0) {
          series = candidate;
          sourceForQuote = provider.name;
          stat.quotes += 1;
          break;
        }
      } catch (error) {
        stat.errors += 1;
        notes.push(`${provider.name}: ${(error as Error).message}`);
      }
    }

    if (!series || !sourceForQuote) {
      quotes.push({
        instrumentId: instrument.id,
        status: 'unresolved',
        currency: instrument.currency,
        notes: notes.length > 0 ? notes : ['Ningún proveedor devolvió serie de precios'],
      });
      continue;
    }

    notes.push(...(series.notes ?? []));

    const startPoint = pickOnOrBefore(series.points, options.window.start);
    const endPoint = pickOnOrBefore(series.points, options.window.end);
    if (!startPoint || !endPoint || startPoint.date === endPoint.date) {
      quotes.push({
        instrumentId: instrument.id,
        status: 'unresolved',
        currency: instrument.currency,
        source: sourceForQuote,
        notes: [...notes, `Serie insuficiente en la ventana (${series.points.length} puntos)`],
      });
      continue;
    }

    let quality: PriceQuality = series.quality;
    if (startPoint.date !== options.window.start) {
      quality = worst(quality, 'medium');
      notes.push(`Inicio de ventana ajustado a ${startPoint.date} (último cierre disponible)`);
    }
    if (endPoint.date !== options.window.end) {
      quality = worst(quality, 'medium');
      notes.push(`Cierre de corte ajustado a ${endPoint.date} (último cierre disponible)`);
    }

    const fx = await getFx(series.currency ?? instrument.currency, options.baseCurrency);
    if (!fx) {
      quotes.push({
        instrumentId: instrument.id,
        status: 'fx-missing',
        currency: instrument.currency,
        source: sourceForQuote,
        startDate: startPoint.date,
        endDate: endPoint.date,
        notes: [...notes, `Sin tipo de cambio ${instrument.currency}/${options.baseCurrency}`],
      });
      continue;
    }

    const startPrice = startPoint.close * fx.start;
    const endPrice = endPoint.close * fx.end;
    const periodReturnPct = round(((endPrice - startPrice) / startPrice) * 100, 4);

    if (fx.start !== 1 || fx.end !== 1) {
      notes.push(
        `Convertido de ${instrument.currency} a ${options.baseCurrency} (${round(fx.start, 4)} → ${round(fx.end, 4)})`,
      );
    }

    quotes.push({
      instrumentId: instrument.id,
      status: 'resolved',
      startPrice: round(startPrice, 6),
      endPrice: round(endPrice, 6),
      startDate: startPoint.date,
      endDate: endPoint.date,
      periodReturnPct,
      currency: options.baseCurrency,
      source: sourceForQuote,
      quality,
      ...(fx.start !== 1 ? { fxRateStart: round(fx.start, 6) } : {}),
      ...(fx.end !== 1 ? { fxRateEnd: round(fx.end, 6) } : {}),
      notes,
    });
  }

  for (const [name, stat] of stats) {
    if (stat.errors > 0) warnings.push(`${name}: ${stat.errors} error(es) de consulta`);
  }

  return { quotes, stats: [...stats.values()], warnings };
}
