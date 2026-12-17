import { NewsletterError } from '@nl/domain';
import type { PricePoint, PriceSeries, QuoteProvider, QuoteQuery } from './types.js';
import type { FileCache } from './cache.js';

interface YahooChartResponse {
  chart?: {
    result?: Array<{
      meta?: { currency?: string; symbol?: string };
      timestamp?: number[];
      indicators?: {
        adjclose?: Array<{ adjclose?: Array<number | null> }>;
        quote?: Array<{ close?: Array<number | null> }>;
      };
    }>;
    error?: unknown;
  };
}

function daysBetween(start: string, end: string): number {
  const ms = new Date(`${end}T00:00:00Z`).getTime() - new Date(`${start}T00:00:00Z`).getTime();
  return Math.max(1, Math.round(ms / 86_400_000));
}

function pickRange(start: string, end: string): string {
  const days = daysBetween(start, end);
  if (days <= 5) return '5d';
  if (days <= 25) return '1mo';
  if (days <= 60) return '3mo';
  if (days <= 400) return '1y';
  return '2y';
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Proveedor Yahoo Finance (endpoint público de gráficos, **no oficial**).
 * Usa `adjclose` cuando está disponible para que splits y dividendos no falseen el retorno.
 * Verificado el 2026-12-11: https://query1.finance.yahoo.com/v8/finance/chart/AAPL
 */
export class YahooProvider implements QuoteProvider {
  readonly name = 'yahoo';

  constructor(
    private readonly options: {
      timeoutMs: number;
      retries: number;
      cache?: FileCache | undefined;
    },
  ) {}

  supports(query: QuoteQuery): boolean {
    return query.instrument.kind !== 'cash' && query.symbol.trim() !== '';
  }

  private async fetchJson(url: string): Promise<YahooChartResponse> {
    let lastError: unknown = null;
    for (let attempt = 0; attempt <= this.options.retries; attempt += 1) {
      try {
        const response = await fetch(url, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; newsletter-financiero/0.1)',
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(this.options.timeoutMs),
        });
        if (!response.ok) {
          throw new NewsletterError(`Yahoo respondió HTTP ${response.status}`, 'MARKET_DATA');
        }
        return (await response.json()) as YahooChartResponse;
      } catch (error) {
        lastError = error;
        if (attempt < this.options.retries) await sleep(300 * 2 ** attempt);
      }
    }
    const reason = lastError instanceof Error ? lastError.message : String(lastError);
    throw new NewsletterError(`Fallo consultando Yahoo: ${reason}`, 'MARKET_DATA');
  }

  async getSeries(query: QuoteQuery): Promise<PriceSeries | null> {
    const cached = await this.options.cache?.get<PriceSeries>(this.name, query.symbol);
    if (cached && cached.points.length > 0) return cached;

    const range = pickRange(query.window.start, query.window.end);
    const url =
      'https://query1.finance.yahoo.com/v8/finance/chart/' +
      `${encodeURIComponent(query.symbol)}?range=${range}&interval=1d&includePrePost=false&events=div%2Csplits`;

    const data = await this.fetchJson(url);
    const result = data.chart?.result?.[0];
    const timestamps = result?.timestamp ?? [];
    if (timestamps.length === 0) return null;

    const closes = result?.indicators?.adjclose?.[0]?.adjclose ?? result?.indicators?.quote?.[0]?.close ?? [];
    const points: PricePoint[] = [];
    timestamps.forEach((ts, i) => {
      const close = closes[i];
      if (typeof close === 'number' && Number.isFinite(close) && close > 0) {
        points.push({ date: new Date(ts * 1000).toISOString().slice(0, 10), close });
      }
    });
    if (points.length === 0) return null;

    const series: PriceSeries = {
      symbol: query.symbol,
      ...(result?.meta?.currency ? { currency: result.meta.currency } : {}),
      points,
      source: this.name,
      quality: 'high',
    };
    await this.options.cache?.set(this.name, query.symbol, series);
    return series;
  }
}
