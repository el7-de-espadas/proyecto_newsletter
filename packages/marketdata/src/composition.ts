import { readFile } from 'node:fs/promises';
import type { CompositionEntry, Instrument, VehicleComposition } from '@nl/domain';

export interface CompositionQuery {
  instrument: Instrument;
  /** Símbolo resuelto del vehículo (p. ej. `IWDA.AS`). */
  symbol: string;
}

/** Fuente de composición de un fondo/ETF (qué hay dentro y con qué peso). */
export interface CompositionProvider {
  readonly name: string;
  getComposition(query: CompositionQuery): Promise<VehicleComposition | null>;
}

/**
 * Normaliza la composición: si las entradas no llegan al 100 % (lo normal cuando la
 * fuente publica solo las mayores posiciones) el resto se agrupa explícitamente en
 * "Resto del vehículo", para no inflar los pesos ni perder valor.
 */
export function normalizeComposition(
  vehicleId: string,
  entries: CompositionEntry[],
  options: { source: string; asOf?: string; notes?: string[] },
): VehicleComposition {
  const notes = [...(options.notes ?? [])];
  const clean = entries.filter((e) => Number.isFinite(e.weight) && e.weight > 0);
  const sum = clean.reduce((acc, e) => acc + e.weight, 0);

  let normalized = clean;
  if (sum > 100.5) {
    notes.push(`Los pesos suman ${sum.toFixed(2)} %, se normalizan a 100 %`);
    normalized = clean.map((e) => ({ ...e, weight: (e.weight / sum) * 100 }));
  } else if (sum > 0 && sum < 99.5) {
    normalized = [...clean, { name: `Resto del vehículo (${vehicleId})`, weight: 100 - sum }];
    notes.push(`Composición parcial: ${sum.toFixed(2)} % publicado, el resto va a "Resto del vehículo"`);
  } else if (sum === 0) {
    notes.push('Composición vacía: no se puede descomponer el vehículo');
  }

  return {
    vehicleId,
    source: options.source,
    ...(options.asOf ? { asOf: options.asOf } : {}),
    entries: normalized,
    notes,
  };
}

interface ManualFile {
  [vehicleId: string]: {
    source?: string;
    asOf?: string;
    entries: CompositionEntry[];
  };
}

/**
 * Composición cargada a mano (`config/composiciones.json`): la vía fiable para fondos
 * españoles o nichos donde ninguna API pública publica la cartera.
 */
export class ManualCompositionProvider implements CompositionProvider {
  readonly name = 'manual';
  private loaded: ManualFile | null = null;

  constructor(private readonly filePath: string) {}

  private async load(): Promise<ManualFile> {
    if (this.loaded) return this.loaded;
    try {
      this.loaded = JSON.parse(await readFile(this.filePath, 'utf8')) as ManualFile;
    } catch {
      this.loaded = {};
    }
    return this.loaded;
  }

  async getComposition(query: CompositionQuery): Promise<VehicleComposition | null> {
    const data = await this.load();
    const keys = [query.instrument.id, query.instrument.id.toUpperCase(), query.symbol, query.symbol.toUpperCase()];
    const entry = keys.map((k) => data[k]).find((candidate) => candidate !== undefined);
    if (!entry || entry.entries.length === 0) return null;

    return normalizeComposition(query.symbol, entry.entries, {
      source: entry.source ?? 'manual',
      ...(entry.asOf ? { asOf: entry.asOf } : {}),
    });
  }
}
