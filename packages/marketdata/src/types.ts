import type { Instrument, PriceQuality } from '@nl/domain';

export interface PricePoint {
  /** ISO `YYYY-MM-DD`. */
  date: string;
  close: number;
}

export interface DateWindow {
  start: string;
  end: string;
}

export interface QuoteQuery {
  instrument: Instrument;
  /** Símbolo resuelto (sheet + symbol-map). */
  symbol: string;
  window: DateWindow;
}

export interface PriceSeries {
  symbol: string;
  currency?: string;
  points: PricePoint[];
  source: string;
  quality: PriceQuality;
  /** Trazabilidad que el proveedor quiera arrastrar (nota del override, ajuste de cierre…). */
  notes?: string[];
}

/**
 * Contrato de proveedor de precios.
 * `getSeries` devuelve `null` cuando el proveedor no conoce el instrumento:
 * eso no es un error, es "no lo tengo" y la cadena pasa al siguiente.
 */
export interface QuoteProvider {
  readonly name: string;
  supports(query: QuoteQuery): boolean;
  getSeries(query: QuoteQuery): Promise<PriceSeries | null>;
}

export interface ProviderStat {
  name: string;
  quotes: number;
  errors: number;
}

/**
 * Encadena varios proveedores en orden: devuelve la primera serie disponible.
 * Se usa para divisas, donde no tiene sentido atarse a un proveedor concreto.
 */
export class ChainQuoteProvider implements QuoteProvider {
  readonly name: string;

  constructor(private readonly providers: QuoteProvider[], name = 'chain') {
    this.name = name;
  }

  supports(): boolean {
    return true;
  }

  async getSeries(query: QuoteQuery): Promise<PriceSeries | null> {
    for (const provider of this.providers) {
      if (!provider.supports(query)) continue;
      try {
        const series = await provider.getSeries(query);
        if (series && series.points.length > 0) return series;
      } catch {
        // se prueba el siguiente proveedor
      }
    }
    return null;
  }
}
