import {
  NewsletterError,
  PortfolioSnapshotSchema,
  parseNumber,
  round,
  type Holding,
  type Instrument,
  type InstrumentKind,
  type PortfolioSnapshot,
} from '@nl/domain';
import type { SheetTable } from './types.js';

const CANONICAL_KEYS = [
  'name',
  'symbol',
  'isin',
  'kind',
  'quantity',
  'value',
  'unitPrice',
  'currency',
  'sector',
  'country',
  'assetClass',
  'link',
] as const;

export type CanonicalKey = (typeof CANONICAL_KEYS)[number];

/** Alias aceptados si el mapeo configurado no encuentra la columna. */
const FALLBACK_ALIASES: Record<CanonicalKey, string[]> = {
  name: ['nombre', 'nombreactivo', 'instrumento', 'activo', 'descripcion', 'fondo'],
  symbol: ['ticker', 'simbolo', 'codigo', 'nemotecnico'],
  isin: ['isin', 'isincode', 'codigoisin'],
  kind: ['tipo', 'tipoactivo', 'tipodeactivo', 'categoria', 'type'],
  quantity: ['cantidad', 'titulos', 'unidades', 'participaciones', 'shares', 'nominal'],
  value: ['valormercado', 'valor', 'valorpor', 'montomercado', 'marketvalue', 'valoractual'],
  unitPrice: ['preciounitario', 'precio', 'valoru', 'nav', 'vl', 'ultimoprecio', 'preciocierre'],
  currency: ['moneda', 'divisa', 'currency'],
  sector: ['sector', 'sectorial'],
  country: ['pais', 'country', 'domicilio'],
  assetClass: ['claseactivo', 'clasedeactivo', 'assetclass', 'tipoactivo', 'categoria'],
  link: ['link', 'url', 'enlace', 'ficha', 'fichatecnica', 'documento', 'pagina', 'web'],
};

const KIND_ALIASES: Record<string, InstrumentKind> = {
  accion: 'equity',
  acciones: 'equity',
  equity: 'equity',
  stock: 'equity',
  etf: 'etf',
  fondocotizado: 'etf',
  fondo: 'fund',
  fondodeinversion: 'fund',
  fondomutuo: 'fund',
  sicav: 'fund',
  fund: 'fund',
  bono: 'bond',
  bonos: 'bond',
  rentafija: 'bond',
  bond: 'bond',
  fixedincome: 'bond',
  liquidez: 'cash',
  efectivo: 'cash',
  caja: 'cash',
  cash: 'cash',
  cripto: 'crypto',
  criptomoneda: 'crypto',
  crypto: 'crypto',
};

const CONNECTORS = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'en', 'por', 'y', 'e', 'a', 'of']);

/**
 * Normaliza encabezados para compararlos: sin acentos, minúsculas y sin conectores,
 * para que "Valor de mercado" ≡ "valormercado" ≡ "Valor Mercado".
 */
export function normalizeHeader(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token !== '' && !CONNECTORS.has(token))
    .join('');
}

/** Puntúa el parecido entre un encabezado y un alias. 0 = no coincide. */
function matchScore(header: string, alias: string): number {
  if (header === '') return 0;
  if (header === alias) return 1000 + alias.length;
  if (alias.length >= 4 && header.includes(alias)) return alias.length;
  return 0;
}

export function normalizeKind(raw: string): InstrumentKind {
  const key = normalizeHeader(raw);
  return KIND_ALIASES[key] ?? 'other';
}

export interface ColumnResolution {
  index: Partial<Record<CanonicalKey, number>>;
  warnings: string[];
}

/** Resuelve, para cada columna canónica, el índice real en la tabla. */
export function resolveColumns(headers: string[], columns: Record<string, string>): ColumnResolution {
  const normalized = headers.map(normalizeHeader);
  const index: Partial<Record<CanonicalKey, number>> = {};
  const warnings: string[] = [];

  for (const key of CANONICAL_KEYS) {
    const configured = columns[key];
    if (configured !== undefined) {
      const at = normalized.indexOf(normalizeHeader(configured));
      if (at >= 0) {
        index[key] = at;
        continue;
      }
      warnings.push(`La columna configurada "${configured}" para "${key}" no existe en el sheet`);
    }

    const aliases = [...FALLBACK_ALIASES[key], normalizeHeader(key)];
    let bestIndex = -1;
    let bestScore = 0;
    normalized.forEach((header, at) => {
      const score = aliases.reduce((acc, alias) => Math.max(acc, matchScore(header, alias)), 0);
      if (score > bestScore) {
        bestScore = score;
        bestIndex = at;
      }
    });
    if (bestIndex >= 0) {
      index[key] = bestIndex;
      if (configured !== undefined) {
        warnings.push(`Se usó la columna "${headers[bestIndex]}" como "${key}" por alias`);
      }
    }
  }

  if (index.name === undefined && index.symbol === undefined) {
    throw new NewsletterError(
      `No se encontró una columna de nombre ni de símbolo. Encabezados vistos: ${headers.join(', ')}`,
      'INGEST',
    );
  }
  const canDeriveValue = index.quantity !== undefined && index.unitPrice !== undefined;
  if (index.value === undefined && !canDeriveValue) {
    throw new NewsletterError(
      `No se encontró la columna de valor de mercado (ni cantidad + precio unitario). Encabezados vistos: ${headers.join(', ')}`,
      'INGEST',
    );
  }
  return { index, warnings };
}

export interface NormalizeOptions {
  asOf: string;
  baseCurrency: string;
  portfolioName: string;
  columns: Record<string, string>;
  source: { kind: 'fixtures' | 'csv' | 'xlsx' | 'gsheets'; ref: string };
}

function slug(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Tabla cruda -> `PortfolioSnapshot` validado.
 * Nada se inventa: cada fila descartada queda registrada con su motivo.
 */
export function toSnapshot(table: SheetTable, options: NormalizeOptions): PortfolioSnapshot {
  const { index, warnings } = resolveColumns(table.headers, options.columns);
  const discarded: { row: number; reason: string }[] = [];

  const cell = (row: string[], key: CanonicalKey): string => {
    const at = index[key];
    if (at === undefined) return '';
    return (row[at] ?? '').trim();
  };

  const merged = new Map<string, Holding>();

  table.rows.forEach((row, i) => {
    const rowNumber = i + 2; // +1 encabezado, +1 base 1
    const name = cell(row, 'name');
    const symbol = cell(row, 'symbol').toUpperCase();
    const isin = cell(row, 'isin').toUpperCase();
    if (!name && !symbol && !isin) {
      if (row.some((c) => c.trim() !== '')) {
        discarded.push({ row: rowNumber, reason: 'fila sin identificador (nombre/símbolo/ISIN)' });
      }
      return;
    }

    const quantity = parseNumber(cell(row, 'quantity'));
    let value = parseNumber(cell(row, 'value'));
    const unitPriceRaw = parseNumber(cell(row, 'unitPrice'));

    if (value === null && quantity !== null && unitPriceRaw !== null) {
      value = round(quantity * unitPriceRaw, 2);
    }
    if (value === null) {
      discarded.push({ row: rowNumber, reason: 'sin valor de mercado' });
      return;
    }
    if (value <= 0) {
      discarded.push({ row: rowNumber, reason: `valor de mercado no positivo (${value})` });
      return;
    }
    if (quantity === null) {
      discarded.push({ row: rowNumber, reason: 'sin cantidad: no se puede calcular retorno' });
      return;
    }
    if (quantity < 0) {
      discarded.push({ row: rowNumber, reason: `cantidad negativa (${quantity})` });
      return;
    }

    const currencyRaw = cell(row, 'currency').toUpperCase();
    const currency = /^[A-Z]{3}$/.test(currencyRaw) ? currencyRaw : options.baseCurrency;
    if (currencyRaw !== '' && currency !== currencyRaw) {
      warnings.push(`Fila ${rowNumber}: moneda "${currencyRaw}" inválida, se asumió ${options.baseCurrency}`);
    }

    const kind = normalizeKind(cell(row, 'kind') || cell(row, 'assetClass'));
    const id = symbol || isin || slug(name);
    const linkRaw = cell(row, 'link');
    // Acepta URL http(s)/file o una ruta relativa (solo se descarga si documents.allowLocalFiles=true).
    const isUrl = /^(https?|file):\/\//i.test(linkRaw);
    const isRelativePath = linkRaw !== '' && !linkRaw.includes(':') && /^[.\w][\w./\\ -]*$/.test(linkRaw);
    const link = isUrl || isRelativePath ? linkRaw : '';
    if (linkRaw !== '' && link === '') {
      warnings.push(`Fila ${rowNumber}: link ignorado (no es http/https ni ruta local): "${linkRaw.slice(0, 60)}"`);
    }

    const instrument: Instrument = {
      id,
      name: name || symbol || isin,
      kind,
      currency,
      ...(symbol ? { symbol } : {}),
      ...(isin ? { isin } : {}),
      ...(cell(row, 'sector') ? { sector: cell(row, 'sector') } : {}),
      ...(cell(row, 'country') ? { country: cell(row, 'country').toUpperCase() } : {}),
      ...(cell(row, 'assetClass') ? { assetClass: cell(row, 'assetClass') } : {}),
      ...(link ? { link } : {}),
    };

    const existing = merged.get(id);
    if (existing) {
      warnings.push(`Fila ${rowNumber}: ${id} duplicado, se agregó al existente`);
      const newValue = round(existing.value + value, 2);
      const newQty = round(existing.quantity + quantity, 6);
      merged.set(id, {
        ...existing,
        quantity: newQty,
        value: newValue,
        unitPrice: newQty > 0 ? round(newValue / newQty, 6) : existing.unitPrice,
        weight: 0,
      });
      return;
    }

    merged.set(id, {
      instrument,
      quantity,
      value: round(value, 2),
      unitPrice: unitPriceRaw ?? (quantity > 0 ? round(value / quantity, 6) : undefined),
      weight: 0,
    });
  });

  if (merged.size === 0) {
    throw new NewsletterError(
      'Ninguna fila del sheet quedó válida. Revisa encabezados y valores (ver docs/CONTRATO_DATOS.md).',
      'INGEST',
    );
  }

  const holdings = [...merged.values()];
  const total = holdings.reduce((acc, h) => acc + h.value, 0);
  const weighted = holdings.map((h) => ({ ...h, weight: Math.min(total > 0 ? h.value / total : 0, 1) }));

  return PortfolioSnapshotSchema.parse({
    asOf: options.asOf,
    baseCurrency: options.baseCurrency,
    portfolioName: options.portfolioName,
    source: options.source,
    holdings: weighted,
    discarded,
    warnings,
  });
}
