import { readFile } from 'node:fs/promises';
import type { PricePoint, PriceSeries, QuoteProvider, QuoteQuery } from './types.js';

interface OverrideEntry {
  /** Valor de cierre en la fecha de corte (VL de la ficha, por ejemplo). */
  price?: number;
  /** Valor al inicio de la ventana. Sin esto no se puede calcular retorno. */
  startPrice?: number;
  /** Fecha del dato; por defecto el fin de la ventana. */
  asOf?: string;
  /** Serie completa si se quiere más precisión. */
  series?: Record<string, number>;
  note?: string;
}

/**
 * Precios puestos a mano. Es la salida para fondos sin API (fichas en PDF, VL de gestora).
 * Siempre entran con `quality: 'low'` y quedan registrados en las notas del quote.
 */
export class ManualOverrideProvider implements QuoteProvider {
  readonly name = 'overrides';
  private loaded: Record<string, OverrideEntry> | null = null;

  constructor(private readonly filePath: string) {}

  supports(): boolean {
    return true;
  }

  private async load(): Promise<Record<string, OverrideEntry>> {
    if (this.loaded) return this.loaded;
    try {
      const raw = await readFile(this.filePath, 'utf8');
      this.loaded = JSON.parse(raw) as Record<string, OverrideEntry>;
      return this.loaded;
    } catch {
      this.loaded = {};
      return this.loaded;
    }
  }

  async getSeries(query: QuoteQuery): Promise<PriceSeries | null> {
    const data = await this.load();
    const keys = [query.instrument.id, query.instrument.id.toUpperCase(), query.symbol, query.symbol.toUpperCase()];
    const entry = keys.map((k) => data[k]).find((candidate) => candidate !== undefined);
    if (!entry) return null;

    const points: PricePoint[] = [];
    if (entry.series) {
      for (const [date, close] of Object.entries(entry.series)) {
        if (Number.isFinite(close) && close > 0) points.push({ date, close });
      }
    } else {
      if (typeof entry.startPrice === 'number' && entry.startPrice > 0) {
        points.push({ date: query.window.start, close: entry.startPrice });
      }
      if (typeof entry.price === 'number' && entry.price > 0) {
        points.push({ date: entry.asOf ?? query.window.end, close: entry.price });
      }
    }
    if (points.length < 2) return null;
    points.sort((a, b) => a.date.localeCompare(b.date));

    return {
      symbol: query.symbol,
      currency: query.instrument.currency,
      points,
      source: this.name,
      quality: 'low',
      notes: [
        entry.note ?? 'precio puesto a mano',
        `dato con fecha ${points[points.length - 1]?.date ?? 'desconocida'}`,
      ],
    };
  }
}
