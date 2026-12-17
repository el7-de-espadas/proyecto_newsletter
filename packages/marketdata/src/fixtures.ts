import { readFile } from 'node:fs/promises';
import type { PricePoint, PriceSeries, QuoteProvider, QuoteQuery } from './types.js';

type FixtureFile = Record<string, Record<string, number>>;

/**
 * Precios desde archivo local (`fixtures/precios-ejemplo.json`).
 * Sirve para el modo demo, las pruebas y como red de seguridad si un proveedor cae:
 * el formato es `{ "AAPL": { "2026-12-03": 100.5, ... } }`.
 */
export class FixtureProvider implements QuoteProvider {
  readonly name = 'fixtures';
  private loaded: FixtureFile | null = null;

  constructor(private readonly filePath: string) {}

  supports(): boolean {
    return true;
  }

  private async load(): Promise<FixtureFile> {
    if (this.loaded) return this.loaded;
    try {
      const raw = await readFile(this.filePath, 'utf8');
      this.loaded = JSON.parse(raw) as FixtureFile;
      return this.loaded;
    } catch {
      this.loaded = {};
      return this.loaded;
    }
  }

  async getSeries(query: QuoteQuery): Promise<PriceSeries | null> {
    const data = await this.load();
    const keys = [query.symbol.toUpperCase(), query.instrument.id.toUpperCase()];
    const series = keys.map((k) => data[k]).find((entry) => entry !== undefined);
    if (!series) return null;

    const points: PricePoint[] = Object.entries(series)
      .map(([date, close]) => ({ date, close }))
      .filter((p) => Number.isFinite(p.close) && p.close > 0)
      .sort((a, b) => a.date.localeCompare(b.date));
    if (points.length === 0) return null;

    return {
      symbol: query.symbol,
      currency: query.instrument.currency,
      points,
      source: this.name,
      quality: 'high',
    };
  }
}
