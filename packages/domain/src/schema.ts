import { z } from 'zod';

export const SCHEMA_VERSION = '1.0.0';

/** Tipo de instrumento. `other` es el cajón de sastre explícito, no un default silencioso. */
export const InstrumentKindSchema = z.enum([
  'equity',
  'etf',
  'fund',
  'bond',
  'cash',
  'crypto',
  'other',
]);
export type InstrumentKind = z.infer<typeof InstrumentKindSchema>;

export const InstrumentSchema = z.object({
  /** Identificador estable dentro del run: symbol ?? isin ?? slug(name). */
  id: z.string().min(1),
  name: z.string().min(1),
  kind: InstrumentKindSchema,
  /** Símbolo tal como lo espera el proveedor de precios (puede venir de symbol-map.json). */
  symbol: z.string().min(1).optional(),
  isin: z.string().min(1).optional(),
  /** ISO-4217 de la moneda en la que cotiza el instrumento. */
  currency: z.string().min(3).max(3),
  sector: z.string().min(1).optional(),
  country: z.string().min(1).optional(),
  assetClass: z.string().min(1).optional(),
  /** URL de la ficha técnica (PDF/HTML/XLSX) de donde salen VL y composición. */
  link: z.string().min(1).optional(),
});
export type Instrument = z.infer<typeof InstrumentSchema>;

/** Trazabilidad de un documento consultado durante el run (ficha técnica). */
export const DocumentRecordSchema = z.object({
  instrumentId: z.string(),
  url: z.string(),
  status: z.enum(['parsed', 'fetched-not-parsed', 'error']),
  contentType: z.string().optional(),
  bytes: z.number().int().optional(),
  sha256: z.string().optional(),
  fetchedAt: z.string().optional(),
  cacheHit: z.boolean().optional(),
  nav: z
    .object({
      value: z.number(),
      currency: z.string().optional(),
      date: z.string().optional(),
    })
    .optional(),
  compositionEntries: z.number().int().default(0),
  notes: z.array(z.string()).default([]),
});
export type DocumentRecord = z.infer<typeof DocumentRecordSchema>;

export const HoldingSchema = z.object({
  instrument: InstrumentSchema,
  quantity: z.number(),
  /** Valor de mercado reportado por el sheet, ya en moneda base. */
  value: z.number(),
  /** Precio unitario; si el sheet no lo trae se deriva de value / quantity. */
  unitPrice: z.number().optional(),
  /** Peso 0..1 sobre el total del snapshot. */
  weight: z.number().min(0).max(1.0001),
});
export type Holding = z.infer<typeof HoldingSchema>;

export const PortfolioSnapshotSchema = z.object({
  asOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  baseCurrency: z.string().length(3),
  portfolioName: z.string().min(1),
  source: z.object({
    kind: z.enum(['fixtures', 'csv', 'xlsx', 'gsheets']),
    ref: z.string().min(1),
  }),
  holdings: z.array(HoldingSchema).min(1),
  /** Filas descartadas con su motivo: se publican, no se esconden. */
  discarded: z.array(z.object({ row: z.number(), reason: z.string() })).default([]),
  warnings: z.array(z.string()).default([]),
});
export type PortfolioSnapshot = z.infer<typeof PortfolioSnapshotSchema>;

export const PriceQualitySchema = z.enum(['high', 'medium', 'low']);
export type PriceQuality = z.infer<typeof PriceQualitySchema>;

export const QuoteStatusSchema = z.enum(['resolved', 'unresolved', 'fx-missing']);
export type QuoteStatus = z.infer<typeof QuoteStatusSchema>;

export const ResolvedQuoteSchema = z.object({
  instrumentId: z.string().min(1),
  status: QuoteStatusSchema,
  /** Precios convertidos a moneda base cuando hubo FX. */
  startPrice: z.number().optional(),
  endPrice: z.number().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  /** Retorno del periodo en porcentaje (0-100), redondeado a 4 decimales. */
  periodReturnPct: z.number().optional(),
  currency: z.string().length(3),
  source: z.string().optional(),
  quality: PriceQualitySchema.optional(),
  fxRateStart: z.number().optional(),
  fxRateEnd: z.number().optional(),
  notes: z.array(z.string()).default([]),
});
export type ResolvedQuote = z.infer<typeof ResolvedQuoteSchema>;

export const MoverSchema = z.object({
  instrumentId: z.string(),
  name: z.string(),
  kind: InstrumentKindSchema,
  currency: z.string().length(3),
  weightPct: z.number(),
  startPrice: z.number(),
  endPrice: z.number(),
  priceDateStart: z.string(),
  priceDateEnd: z.string(),
  periodReturnPct: z.number(),
  contributionPct: z.number(),
  valueStart: z.number(),
  valueEnd: z.number(),
  source: z.string(),
  quality: PriceQualitySchema,
});
export type Mover = z.infer<typeof MoverSchema>;

export const BreakdownRowSchema = z.object({
  key: z.string(),
  weightPct: z.number(),
  periodReturnPct: z.number(),
  contributionPct: z.number(),
  positions: z.number().int(),
});
export type BreakdownRow = z.infer<typeof BreakdownRowSchema>;

export const UnresolvedSchema = z.object({
  instrumentId: z.string(),
  name: z.string(),
  reason: z.string(),
  weightPct: z.number(),
});

export const PeriodAnalysisSchema = z.object({
  window: z.object({
    start: z.string(),
    end: z.string(),
    days: z.number().int().positive(),
    label: z.string(),
  }),
  totals: z.object({
    startValue: z.number(),
    endValue: z.number(),
    absoluteChange: z.number(),
    periodReturnPct: z.number(),
    coveragePct: z.number(),
    positionsTotal: z.number().int(),
    positionsResolved: z.number().int(),
  }),
  movers: z.array(MoverSchema),
  gainers: z.array(MoverSchema),
  losers: z.array(MoverSchema),
  breakdowns: z.object({
    byAssetClass: z.array(BreakdownRowSchema),
    bySector: z.array(BreakdownRowSchema),
    byCountry: z.array(BreakdownRowSchema),
    byCurrency: z.array(BreakdownRowSchema),
  }),
  concentration: z.object({
    top5Pct: z.number(),
    hhi: z.number(),
    positionsCount: z.number().int(),
  }),
  topPositions: z.array(z.object({ name: z.string(), weightPct: z.number() })),
  unresolved: z.array(UnresolvedSchema),
  highlights: z.array(z.string()),
  warnings: z.array(z.string()),
});
export type PeriodAnalysis = z.infer<typeof PeriodAnalysisSchema>;

export const RunStatusSchema = z.enum(['ok', 'degraded', 'failed']);
export type RunStatus = z.infer<typeof RunStatusSchema>;

export const RunManifestSchema = z.object({
  runId: z.string(),
  status: RunStatusSchema,
  exitCode: z.number().int(),
  schemaVersion: z.string(),
  startedAt: z.string(),
  finishedAt: z.string(),
  durationMs: z.number(),
  source: z.object({ kind: z.string(), ref: z.string() }),
  counts: z.object({
    holdings: z.number().int(),
    resolved: z.number().int(),
    unresolved: z.number().int(),
  }),
  coveragePct: z.number(),
  minCoveragePct: z.number(),
  sources: z.array(z.object({ name: z.string(), quotes: z.number().int(), errors: z.number().int() })),
  /** % del valor del portafolio con composición conocida (si el look-through está activo). */
  lookThroughDecompositionPct: z.number().optional(),
  warnings: z.array(z.string()),
  artifacts: z.object({ json: z.string(), markdown: z.string(), html: z.string() }).optional(),
});
export type RunManifest = z.infer<typeof RunManifestSchema>;

/** Una línea de composición de un fondo/ETF. */
export const CompositionEntrySchema = z.object({
  name: z.string().min(1),
  /** Peso dentro del vehículo (0-100). */
  weight: z.number().min(0).max(100),
  symbol: z.string().optional(),
  isin: z.string().optional(),
  sector: z.string().optional(),
  country: z.string().optional(),
});
export type CompositionEntry = z.infer<typeof CompositionEntrySchema>;

export const VehicleCompositionSchema = z.object({
  vehicleId: z.string(),
  source: z.string(),
  asOf: z.string().optional(),
  entries: z.array(CompositionEntrySchema),
  notes: z.array(z.string()),
});
export type VehicleComposition = z.infer<typeof VehicleCompositionSchema>;

/** Totales convertidos a una moneda de presentación (p. ej. COP para el newsletter). */
export const DisplayTotalsSchema = z.object({
  currency: z.string().length(3),
  fxRate: z.number(),
  fxDate: z.string(),
  startValue: z.number(),
  endValue: z.number(),
  absoluteChange: z.number(),
  periodReturnPct: z.number(),
});
export type DisplayTotals = z.infer<typeof DisplayTotalsSchema>;

/** Un subyacente consolidado: lo que hay de verdad debajo de los vehículos. */
export const LookThroughRowSchema = z.object({
  key: z.string(),
  name: z.string(),
  symbol: z.string().optional(),
  isin: z.string().optional(),
  sector: z.string().optional(),
  country: z.string().optional(),
  /** Peso que viene de posiciones directas del portafolio (%). */
  directPct: z.number(),
  /** Peso que viene de la composición de fondos/ETFs (%). */
  viaVehiclesPct: z.number(),
  /** directPct + viaVehiclesPct sobre el valor total del portafolio. */
  effectivePct: z.number(),
  vehicles: z.array(z.string()),
});
export type LookThroughRow = z.infer<typeof LookThroughRowSchema>;

export const LookThroughSchema = z.object({
  enabled: z.boolean(),
  /** % del valor del portafolio para el que se conoce la composición del vehículo. */
  decompositionPct: z.number(),
  totalValue: z.number(),
  rows: z.array(LookThroughRowSchema),
  bySector: z.array(z.object({ key: z.string(), weightPct: z.number() })),
  byCountry: z.array(z.object({ key: z.string(), weightPct: z.number() })),
  vehicles: z.array(
    z.object({
      instrumentId: z.string(),
      name: z.string(),
      source: z.string(),
      asOf: z.string().optional(),
      entries: z.number().int(),
      weightPct: z.number(),
    }),
  ),
  warnings: z.array(z.string()),
});
export type LookThrough = z.infer<typeof LookThroughSchema>;

/** Configuración del run: `config/newsletter.config.json`. */
export const NewsletterConfigSchema = z.object({
  portfolio: z.object({
    name: z.string().min(1).default('Portafolio'),
    baseCurrency: z.string().length(3).default('USD'),
  }),
  period: z.object({
    days: z.number().int().positive().default(7),
    timezone: z.string().min(1).default('America/Bogota'),
  }),
  sheet: z.object({
    /** Canónica -> encabezado real del sheet. */
    columns: z.record(z.string(), z.string()),
  }),
  providers: z.object({
    order: z.array(z.string()).default(['overrides', 'fixtures', 'yahoo']),
    fixturesPath: z.string().default('fixtures/precios-ejemplo.json'),
    overridesPath: z.string().default('config/overrides.json'),
    symbolMapPath: z.string().default('config/symbol-map.json'),
    cacheDir: z.string().default('runs/.cache'),
    cacheTtlHours: z.number().nonnegative().default(12),
    retries: z.number().int().nonnegative().default(2),
    timeoutMs: z.number().int().positive().default(15000),
  }),
  quality: z.object({
    minCoveragePct: z.number().min(0).max(100).default(90),
    topMovers: z.number().int().positive().default(5),
  }),
  /** Monedas adicionales en las que se publican los totales (la base del cálculo no cambia). */
  display: z
    .object({
      currencies: z.array(z.string().length(3)).default([]),
    })
    .default({ currencies: [] }),
  /** Descarga y lectura de las fichas técnicas enlazadas en el sheet (columna `link`). */
  documents: z
    .object({
      enabled: z.boolean().default(true),
      cacheDir: z.string().default('runs/.cache/documents'),
      cacheTtlHours: z.number().nonnegative().default(168),
      timeoutMs: z.number().int().positive().default(20000),
      retries: z.number().int().nonnegative().default(1),
      /** Tamaño máximo del archivo a descargar. */
      maxBytes: z.number().int().positive().default(15_000_000),
      /** Permite `file://` y rutas locales: solo para demo/tests, nunca en producción. */
      allowLocalFiles: z.boolean().default(false),
      /** Historial local de VL: una ficha trae un solo VL, el retorno necesita el de la semana anterior. */
      navHistoryPath: z.string().default('runs/.cache/nav-history.json'),
      navHistorySeedPaths: z.array(z.string()).default([]),
      userAgent: z.string().default('Mozilla/5.0 (compatible; newsletter-financiero/0.1)'),
    })
    .default({
      enabled: true,
      cacheDir: 'runs/.cache/documents',
      cacheTtlHours: 168,
      timeoutMs: 20000,
      retries: 1,
      maxBytes: 15_000_000,
      allowLocalFiles: false,
      navHistoryPath: 'runs/.cache/nav-history.json',
      navHistorySeedPaths: [],
      userAgent: 'Mozilla/5.0 (compatible; newsletter-financiero/0.1)',
    }),
  /** Descomposición de fondos y ETFs en sus subyacentes. */
  lookThrough: z
    .object({
      enabled: z.boolean().default(false),
      maxRows: z.number().int().positive().default(20),
      manualPath: z.string().default('config/composiciones.json'),
      useYahoo: z.boolean().default(false),
      minVehicleWeightPct: z.number().min(0).max(100).default(0),
    })
    .default({
      enabled: false,
      maxRows: 20,
      manualPath: 'config/composiciones.json',
      useYahoo: false,
      minVehicleWeightPct: 0,
    }),
  output: z.object({
    dir: z.string().default('runs'),
    title: z.string().default('Newsletter semanal de portafolio'),
  }),
});
export type NewsletterConfig = z.infer<typeof NewsletterConfigSchema>;
