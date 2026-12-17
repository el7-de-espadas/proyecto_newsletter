import {
  SCHEMA_VERSION,
  type DisplayTotals,
  type DocumentRecord,
  type LookThrough,
  type PeriodAnalysis,
} from '@nl/domain';

export interface NewsletterMeta {
  title: string;
  generatedAt: string;
  portfolioName: string;
  baseCurrency: string;
  weightsAsOf: string;
  source: { kind: string; ref: string };
  sources: { name: string; quotes: number; errors: number }[];
  /** Totales convertidos a monedas de presentación (COP, EUR…). */
  display?: DisplayTotals[];
  /** Descomposición en subyacentes; `null` cuando está desactivada. */
  lookThrough?: LookThrough | null;
  /** Fichas técnicas consultadas (columna `link`), con su trazabilidad. */
  documents?: DocumentRecord[];
}

export const METHODOLOGY = {
  periodReturn:
    'endPrice / startPrice - 1, usando el último cierre disponible en o antes de la fecha de corte y en o antes del inicio de la ventana; se usan cierres ajustados.',
  contribution:
    'peso inicial (sobre las posiciones con precio) x retorno del periodo; atribución de primer orden, ignora flujos y rebalanceos intra-periodo.',
  fx: 'si la moneda del instrumento difiere de la moneda base, los precios se convierten con el par spot al inicio y al fin de la ventana.',
  coverage:
    'porcentaje del valor de mercado del snapshot que quedó con precio resuelto; las posiciones sin precio no entran en los totales.',
  concentration: 'HHI = suma de los pesos al cuadrado (0 = diversificación perfecta, 1 = posición única).',
  display:
    'los cálculos se hacen en la moneda base; cada extremo de la ventana se convierte con el tipo de cambio de su fecha, así que la variación en moneda de presentación incluye el efecto cambiario.',
  lookThrough:
    'peso efectivo del subyacente = Σ (valor del vehículo × peso dentro del vehículo) + posición directa, sobre el valor total del portafolio. Requiere composición del vehículo (manual o fuente externa) y no descuenta doble contabilidad entre vehículos distintos.',
  documents:
    'las fichas técnicas enlazadas en la columna `link` se descargan y se parsean (PDF/HTML/XLSX). Una ficha trae un solo VL: el retorno se calcula con el historial local de VL del instrumento.',
} as const;

/**
 * Documento de salida `newsletter.json`: el insumo estructurado para redactar,
 * publicar o auditar. Es el contrato de `docs/CONTRATO_DATOS.md`.
 */
export function buildNewsletterDocument(analysis: PeriodAnalysis, meta: NewsletterMeta) {
  return {
    schemaVersion: SCHEMA_VERSION,
    generatedAt: meta.generatedAt,
    title: meta.title,
    portfolio: {
      name: meta.portfolioName,
      baseCurrency: meta.baseCurrency,
      weightsAsOf: meta.weightsAsOf,
      source: meta.source,
    },
    window: analysis.window,
    totals: analysis.totals,
    display: meta.display ?? [],
    lookThrough: meta.lookThrough ?? null,
    documents: meta.documents ?? [],
    movers: {
      gainers: analysis.gainers,
      losers: analysis.losers,
      all: analysis.movers,
    },
    breakdowns: analysis.breakdowns,
    concentration: analysis.concentration,
    topPositions: analysis.topPositions,
    unresolved: analysis.unresolved,
    highlights: analysis.highlights,
    methodology: METHODOLOGY,
    sources: meta.sources,
    warnings: analysis.warnings,
  };
}

export type NewsletterDocument = ReturnType<typeof buildNewsletterDocument>;
