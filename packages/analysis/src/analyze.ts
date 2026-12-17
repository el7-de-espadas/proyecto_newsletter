import {
  pct,
  round,
  type BreakdownRow,
  type Holding,
  type Mover,
  type PeriodAnalysis,
  type PortfolioSnapshot,
  type ResolvedQuote,
} from '@nl/domain';
import type { Window } from './window.js';

export interface AnalyzeOptions {
  window: Window;
  topMovers: number;
  baseCurrency: string;
}

/** Fila con precio resuelto y su contribución ya calculada (en puntos porcentuales). */
interface ScoredRow {
  holding: Holding;
  quote: ResolvedQuote & {
    startPrice: number;
    endPrice: number;
    periodReturnPct: number;
    startDate: string;
    endDate: string;
  };
  valueStart: number;
  valueEnd: number;
  contributionPct: number;
}

function fmt(n: number, decimals = 2): string {
  return n.toFixed(decimals).replace('.', ',');
}

function signed(n: number, decimals = 2): string {
  return `${n >= 0 ? '+' : '−'}${fmt(Math.abs(n), decimals)}`;
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const bucket = map.get(k);
    if (bucket) bucket.push(item);
    else map.set(k, [item]);
  }
  return map;
}

const totalStartOf = (rows: ScoredRow[]): number => rows.reduce((acc, r) => acc + r.valueStart, 0);

/**
 * Desglose por una dimensión (clase de activo, sector, país, moneda).
 * `periodReturnPct` de un grupo = suma de contribuciones / peso del grupo dentro de lo resuelto.
 */
function breakdown(
  rows: ScoredRow[],
  snapshot: PortfolioSnapshot,
  keyOf: (holding: Holding) => string,
): BreakdownRow[] {
  const totalSnapshotValue = snapshot.holdings.reduce((acc, h) => acc + h.value, 0);
  const totalStart = totalStartOf(rows);

  const startByGroup = new Map<string, number>();
  const contributionByGroup = new Map<string, number>();
  for (const row of rows) {
    const key = keyOf(row.holding);
    startByGroup.set(key, (startByGroup.get(key) ?? 0) + row.valueStart);
    contributionByGroup.set(key, (contributionByGroup.get(key) ?? 0) + row.contributionPct);
  }

  return [...groupBy(snapshot.holdings, keyOf).entries()]
    .map(([key, holdings]) => {
      const groupValue = holdings.reduce((acc, h) => acc + h.value, 0);
      const startResolved = startByGroup.get(key) ?? 0;
      const contribution = contributionByGroup.get(key) ?? 0;
      const share = totalStart > 0 ? startResolved / totalStart : 0;
      const periodReturnPct = share > 0 ? contribution / share : 0;
      return {
        key,
        weightPct: round(pct(groupValue, totalSnapshotValue), 2),
        periodReturnPct: round(periodReturnPct, 2),
        contributionPct: round(contribution, 2),
        positions: holdings.length,
      };
    })
    .sort((a, b) => b.weightPct - a.weightPct);
}

/**
 * Cálculo del periodo. Todo lo que no tiene precio queda fuera de los totales
 * y se lista en `unresolved`: no se imputan precios ni retornos.
 */
export function analyze(
  snapshot: PortfolioSnapshot,
  quotes: ResolvedQuote[],
  options: AnalyzeOptions,
): PeriodAnalysis {
  const quoteById = new Map(quotes.map((q) => [q.instrumentId, q]));
  const totalSnapshotValue = snapshot.holdings.reduce((acc, h) => acc + h.value, 0);

  const scored: ScoredRow[] = [];
  const unresolved: PeriodAnalysis['unresolved'] = [];
  const warnings: string[] = [...snapshot.warnings];

  for (const holding of snapshot.holdings) {
    const quote = quoteById.get(holding.instrument.id);
    const usable =
      quote !== undefined &&
      quote.status === 'resolved' &&
      typeof quote.startPrice === 'number' &&
      typeof quote.endPrice === 'number' &&
      typeof quote.startDate === 'string' &&
      typeof quote.endDate === 'string' &&
      typeof quote.periodReturnPct === 'number';

    if (!usable) {
      const reason =
        quote === undefined
          ? 'sin cotización'
          : quote.status === 'fx-missing'
            ? 'sin tipo de cambio a la moneda base'
            : quote.notes.length > 0
              ? quote.notes.join('; ')
              : 'no resuelto';
      unresolved.push({
        instrumentId: holding.instrument.id,
        name: holding.instrument.name,
        reason,
        weightPct: round(holding.weight * 100, 2),
      });
      continue;
    }

    const resolved = quote as ScoredRow['quote'];
    if (resolved.quality !== undefined && resolved.quality !== 'high') {
      warnings.push(
        `${holding.instrument.id}: calidad de precio "${resolved.quality}" (${resolved.notes.join('; ') || 'sin detalle'})`,
      );
    }

    scored.push({
      holding,
      quote: resolved,
      valueStart: round(holding.quantity * resolved.startPrice, 2),
      valueEnd: round(holding.quantity * resolved.endPrice, 2),
      contributionPct: 0,
    });
  }

  const totalStart = totalStartOf(scored);
  const totalEnd = scored.reduce((acc, r) => acc + r.valueEnd, 0);

  for (const row of scored) {
    const weightStart = totalStart > 0 ? row.valueStart / totalStart : 0;
    row.contributionPct = weightStart * row.quote.periodReturnPct;
  }

  const portfolioReturnPct = round(
    scored.reduce((acc, r) => acc + r.contributionPct, 0),
    2,
  );

  const movers: Mover[] = scored.map((row) => ({
    instrumentId: row.holding.instrument.id,
    name: row.holding.instrument.name,
    kind: row.holding.instrument.kind,
    currency: row.quote.currency,
    weightPct: round(row.holding.weight * 100, 2),
    startPrice: round(row.quote.startPrice, 4),
    endPrice: round(row.quote.endPrice, 4),
    priceDateStart: row.quote.startDate,
    priceDateEnd: row.quote.endDate,
    periodReturnPct: round(row.quote.periodReturnPct, 2),
    contributionPct: round(row.contributionPct, 2),
    valueStart: row.valueStart,
    valueEnd: row.valueEnd,
    source: row.quote.source ?? 'unknown',
    quality: row.quote.quality ?? 'low',
  }));

  const byContribution = [...movers].sort((a, b) => b.contributionPct - a.contributionPct);
  const gainers = byContribution.filter((m) => m.contributionPct > 0).slice(0, options.topMovers);
  const losers = byContribution
    .filter((m) => m.contributionPct < 0)
    .slice(-options.topMovers)
    .reverse();

  const resolvedIds = new Set(scored.map((r) => r.holding.instrument.id));
  const resolvedSnapshotValue = snapshot.holdings
    .filter((h) => resolvedIds.has(h.instrument.id))
    .reduce((acc, h) => acc + h.value, 0);

  const weightsDesc = snapshot.holdings.map((h) => h.weight).sort((a, b) => b - a);
  const top5Pct = round(weightsDesc.slice(0, 5).reduce((acc, w) => acc + w, 0) * 100, 2);
  const hhi = round(weightsDesc.reduce((acc, w) => acc + w * w, 0), 4);

  const keyOf =
    (field: 'assetClass' | 'sector' | 'country' | 'currency') =>
    (h: Holding): string => {
      if (field === 'currency') return h.instrument.currency;
      const value = h.instrument[field];
      if (typeof value === 'string' && value.trim() !== '') return value;
      return field === 'assetClass' ? h.instrument.kind : 'Sin clasificar';
    };

  const breakdowns = {
    byAssetClass: breakdown(scored, snapshot, keyOf('assetClass')),
    bySector: breakdown(scored, snapshot, keyOf('sector')),
    byCountry: breakdown(scored, snapshot, keyOf('country')),
    byCurrency: breakdown(scored, snapshot, keyOf('currency')),
  };

  const topPositions = [...snapshot.holdings]
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 10)
    .map((h) => ({ name: h.instrument.name, weightPct: round(h.weight * 100, 2) }));

  const coveragePct = round(pct(resolvedSnapshotValue, totalSnapshotValue), 2);

  const highlights: string[] = [];
  if (scored.length > 0) {
    const best = byContribution[0];
    if (portfolioReturnPct >= 0) {
      const bestText =
        best !== undefined && best.contributionPct > 0
          ? `, impulsado por ${best.name} (${signed(best.contributionPct)} pp)`
          : '';
      highlights.push(`El portafolio avanzó ${fmt(portfolioReturnPct)} % en el periodo${bestText}.`);
    } else {
      const bestText =
        best !== undefined && best.contributionPct > 0
          ? `; el mejor aporte fue ${best.name} (${signed(best.contributionPct)} pp)`
          : '';
      highlights.push(
        `El portafolio cayó ${fmt(Math.abs(portfolioReturnPct))} % en el periodo${bestText}.`,
      );
    }
  }
  const worst = byContribution.at(-1);
  if (worst !== undefined && worst.contributionPct < 0) {
    highlights.push(`El mayor lastre fue ${worst.name} (${signed(worst.contributionPct)} pp).`);
  }
  const topClass = breakdowns.byAssetClass[0];
  if (topClass !== undefined) {
    highlights.push(
      `Mayor clase de activo: ${topClass.key} con ${fmt(topClass.weightPct)} % del portafolio y retorno ${signed(topClass.periodReturnPct)} % en el periodo.`,
    );
  }
  if (unresolved.length > 0) {
    const unresolvedWeight = round(unresolved.reduce((acc, u) => acc + u.weightPct, 0), 2);
    highlights.push(
      `${unresolved.length} posición(es) sin precio (${fmt(unresolvedWeight)} % del valor): ${unresolved
        .map((u) => u.name)
        .join(', ')}.`,
    );
  }
  if (top5Pct >= 60 && snapshot.holdings.length > 5) {
    highlights.push(
      `Concentración alta: las cinco mayores posiciones suman ${fmt(top5Pct)} % del portafolio.`,
    );
  }
  for (const item of snapshot.discarded) {
    warnings.push(`Fila ${item.row} descartada: ${item.reason}`);
  }

  return {
    window: options.window,
    totals: {
      startValue: round(totalStart, 2),
      endValue: round(totalEnd, 2),
      absoluteChange: round(totalEnd - totalStart, 2),
      periodReturnPct: portfolioReturnPct,
      coveragePct,
      positionsTotal: snapshot.holdings.length,
      positionsResolved: scored.length,
    },
    movers,
    gainers,
    losers,
    breakdowns,
    concentration: { top5Pct, hhi, positionsCount: snapshot.holdings.length },
    topPositions,
    unresolved,
    highlights,
    warnings,
  };
}
