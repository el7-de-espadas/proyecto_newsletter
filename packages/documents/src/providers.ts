import {
  DocumentRecordSchema,
  type DocumentRecord,
  type Instrument,
  type VehicleComposition,
} from '@nl/domain';
import {
  normalizeComposition,
  type CompositionProvider,
  type CompositionQuery,
  type PriceSeries,
  type QuoteProvider,
  type QuoteQuery,
} from '@nl/marketdata';
import { extractDocument } from './extract.js';
import { parseFactsheet } from './factsheet.js';
import { DocumentFetcher } from './fetch.js';
import { NavHistoryStore, type NavPoint } from './nav-history.js';
import type { DocumentsConfig } from './types.js';

export interface FactsheetOutcome {
  record: DocumentRecord;
  composition: VehicleComposition | null;
  navPoint: NavPoint | null;
}

/**
 * Orquesta la lectura de las fichas técnicas: descarga -> texto -> parser -> VL y composición.
 * Un link que falla no rompe el run: queda como `DocumentRecord` en estado `error`.
 */
export class FactsheetService {
  private readonly fetcher: DocumentFetcher;
  private readonly history: NavHistoryStore;
  private readonly cache = new Map<string, FactsheetOutcome>();

  constructor(private readonly config: DocumentsConfig) {
    this.fetcher = new DocumentFetcher(config);
    this.history = new NavHistoryStore(config.navHistoryPath, config.navHistorySeedPaths);
  }

  async inspect(instrument: Instrument, asOf: string): Promise<FactsheetOutcome | null> {
    if (!instrument.link) return null;
    const cached = this.cache.get(instrument.id);
    if (cached) return cached;

    const url = instrument.link;
    try {
      const document = await this.fetcher.fetch(url);
      const extracted = await extractDocument({
        contentType: document.contentType,
        url: document.finalUrl,
        bytes: document.body,
      });
      const parsed = parseFactsheet(extracted.text);

      const composition =
        parsed.composition.length > 0
          ? normalizeComposition(instrument.symbol ?? instrument.id, parsed.composition, {
              source: `ficha (${document.finalUrl})`,
              ...(parsed.nav?.date ? { asOf: parsed.nav.date } : {}),
              notes: parsed.notes,
            })
          : null;

      let navPoint: NavPoint | null = null;
      if (parsed.nav) {
        navPoint = {
          date: parsed.nav.date ?? asOf,
          value: parsed.nav.value,
          ...(parsed.nav.currency ? { currency: parsed.nav.currency } : {}),
        };
        await this.history.record(instrument.id, navPoint);
      }

      const record: DocumentRecord = DocumentRecordSchema.parse({
        instrumentId: instrument.id,
        url,
        status: parsed.nav || composition ? 'parsed' : 'fetched-not-parsed',
        contentType: document.contentType,
        bytes: document.bytes,
        sha256: document.sha256,
        fetchedAt: document.fetchedAt,
        cacheHit: document.cacheHit,
        ...(parsed.nav ? { nav: parsed.nav } : {}),
        compositionEntries: parsed.composition.length,
        notes: [...parsed.notes, ...parsed.warnings, `tipo: ${extracted.kind}`],
      });

      const outcome: FactsheetOutcome = { record, composition, navPoint };
      this.cache.set(instrument.id, outcome);
      return outcome;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const record: DocumentRecord = DocumentRecordSchema.parse({
        instrumentId: instrument.id,
        url,
        status: 'error',
        compositionEntries: 0,
        notes: [message],
      });
      const outcome: FactsheetOutcome = { record, composition: null, navPoint: null };
      this.cache.set(instrument.id, outcome);
      return outcome;
    }
  }

  /** Serie de VL conocidos (historial + el de esta ficha). */
  async navPoints(instrument: Instrument): Promise<NavPoint[]> {
    return this.history.points(instrument.id);
  }

  /** Documentos consultados en este run, en orden de consulta. */
  records(): DocumentRecord[] {
    return [...this.cache.values()].map((outcome) => outcome.record);
  }
}

/** Precios de fondos/bonos a partir del VL de su ficha (necesita ≥2 fechas en el historial). */
export class FactsheetPriceProvider implements QuoteProvider {
  readonly name = 'factsheet';

  constructor(
    private readonly service: FactsheetService,
    private readonly asOf: string,
  ) {}

  supports(query: QuoteQuery): boolean {
    return Boolean(query.instrument.link) && query.instrument.kind !== 'cash';
  }

  async getSeries(query: QuoteQuery): Promise<PriceSeries | null> {
    await this.service.inspect(query.instrument, this.asOf);
    const points = await this.service.navPoints(query.instrument);
    if (points.length < 2) return null;
    return {
      symbol: query.symbol || query.instrument.id,
      currency: query.instrument.currency,
      points: points.map((p) => ({ date: p.date, close: p.value })),
      source: this.name,
      quality: 'medium',
      notes: ['VL de la ficha técnica enlazada (historial local)'],
    };
  }
}

/** Composición del vehículo extraída de su ficha técnica. */
export class FactsheetCompositionProvider implements CompositionProvider {
  readonly name = 'factsheet';

  constructor(
    private readonly service: FactsheetService,
    private readonly asOf: string,
  ) {}

  async getComposition(query: CompositionQuery): Promise<VehicleComposition | null> {
    if (!query.instrument.link) return null;
    const outcome = await this.service.inspect(query.instrument, this.asOf);
    return outcome?.composition ?? null;
  }
}
