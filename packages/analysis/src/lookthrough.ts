import {
  pct,
  round,
  type Holding,
  type LookThrough,
  type LookThroughRow,
  type PortfolioSnapshot,
  type VehicleComposition,
} from '@nl/domain';

export interface LookThroughOptions {
  maxRows: number;
  /** Ignora vehículos por debajo de este peso (% del portafolio) al descomponer. */
  minVehicleWeightPct?: number;
}

interface UnterlyingAccumulator {
  key: string;
  name: string;
  symbol?: string;
  isin?: string;
  sector?: string;
  country?: string;
  direct: number;
  via: number;
  vehicles: Set<string>;
}

function slug(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function keyOf(entry: { name: string; symbol?: string; isin?: string }): string {
  return entry.symbol?.toUpperCase() ?? entry.isin?.toUpperCase() ?? slug(entry.name);
}

const byAmountDesc = (a: { amount: number }, b: { amount: number }): number => b.amount - a.amount;

/**
 * Look-through: consolida los subyacentes reales sumando las posiciones directas y
 * la composición de cada fondo/ETF.
 *
 * Peso efectivo del subyacente = Σ (valor del vehículo × peso del subyacente dentro del vehículo)
 * + valor de la posición directa, sobre el valor total del portafolio.
 */
export function buildLookThrough(
  snapshot: PortfolioSnapshot,
  compositions: Map<string, VehicleComposition | null>,
  options: LookThroughOptions,
): LookThrough {
  const totalValue = snapshot.holdings.reduce((acc, h) => acc + h.value, 0);
  const accumulated = new Map<string, UnterlyingAccumulator>();
  const warnings: string[] = [];
  const vehicles: LookThrough['vehicles'] = [];
  let decomposedValue = 0;

  const add = (
    target: { name: string; symbol?: string; isin?: string; sector?: string; country?: string },
    patch: { direct?: number; via?: number; vehicleId?: string },
  ): void => {
    const key = keyOf(target);
    const existing = accumulated.get(key);
    const row: UnterlyingAccumulator =
      existing ??
      {
        key,
        name: target.name,
        ...(target.symbol ? { symbol: target.symbol } : {}),
        ...(target.isin ? { isin: target.isin } : {}),
        ...(target.sector ? { sector: target.sector } : {}),
        ...(target.country ? { country: target.country } : {}),
        direct: 0,
        via: 0,
        vehicles: new Set<string>(),
      };
    row.direct += patch.direct ?? 0;
    row.via += patch.via ?? 0;
    if (patch.vehicleId) row.vehicles.add(patch.vehicleId);
    if (!row.sector && target.sector) row.sector = target.sector;
    if (!row.country && target.country) row.country = target.country;
    accumulated.set(key, row);
  };

  for (const holding of snapshot.holdings) {
    const weightPct = totalValue > 0 ? (holding.value / totalValue) * 100 : 0;
    const composition = compositions.get(holding.instrument.id) ?? null;
    const worthDecomposing = weightPct >= (options.minVehicleWeightPct ?? 0);

    if (composition && composition.entries.length > 0 && worthDecomposing) {
      decomposedValue += holding.value;
      vehicles.push({
        instrumentId: holding.instrument.id,
        name: holding.instrument.name,
        source: composition.source,
        ...(composition.asOf ? { asOf: composition.asOf } : {}),
        entries: composition.entries.length,
        weightPct: round(weightPct, 2),
      });
      for (const entry of composition.entries) {
        add(
          {
            name: entry.name,
            ...(entry.symbol ? { symbol: entry.symbol } : {}),
            ...(entry.isin ? { isin: entry.isin } : {}),
            ...(entry.sector ? { sector: entry.sector } : {}),
            ...(entry.country ? { country: entry.country } : {}),
          },
          { via: (holding.value * entry.weight) / 100, vehicleId: holding.instrument.id },
        );
      }
      continue;
    }

    // Sin composición: la posición entra tal cual, y se dice.
    add(holdingInstrumentAsUnderlying(holding), { direct: holding.value });
    if (holding.instrument.kind === 'fund' || holding.instrument.kind === 'etf') {
      warnings.push(
        `${holding.instrument.id}: sin composición conocida, cuenta como posición directa (${round(weightPct, 2)} % del portafolio)`,
      );
    }
  }

  const all = [...accumulated.values()];
  const sorted = all
    .map((row) => ({
      row,
      amount: row.direct + row.via,
    }))
    .sort(byAmountDesc);

  const keep = sorted.slice(0, options.maxRows);
  const rest = sorted.slice(options.maxRows);
  const restAmount = rest.reduce((acc, item) => acc + item.amount, 0);

  const toLookThroughRow = (row: UnterlyingAccumulator): LookThroughRow => ({
    key: row.key,
    name: row.name,
    ...(row.symbol ? { symbol: row.symbol } : {}),
    ...(row.isin ? { isin: row.isin } : {}),
    ...(row.sector ? { sector: row.sector } : {}),
    ...(row.country ? { country: row.country } : {}),
    directPct: round(pct(row.direct, totalValue), 2),
    viaVehiclesPct: round(pct(row.via, totalValue), 2),
    effectivePct: round(pct(row.direct + row.via, totalValue), 2),
    vehicles: [...row.vehicles].sort(),
  });

  const rows: LookThroughRow[] = keep.map((item) => toLookThroughRow(item.row));
  if (restAmount > 0) {
    rows.push({
      key: 'otros-subyacentes',
      name: `Otros subyacentes (${rest.length})`,
      directPct: round(pct(rest.reduce((a, i) => a + i.row.direct, 0), totalValue), 2),
      viaVehiclesPct: round(pct(rest.reduce((a, i) => a + i.row.via, 0), totalValue), 2),
      effectivePct: round(pct(restAmount, totalValue), 2),
      vehicles: [],
    });
  }

  const aggregate = (pick: (row: UnterlyingAccumulator) => string): { key: string; weightPct: number }[] => {
    const map = new Map<string, number>();
    for (const row of all) {
      const key = pick(row) || 'Sin clasificar';
      map.set(key, (map.get(key) ?? 0) + row.direct + row.via);
    }
    return [...map.entries()]
      .map(([key, amount]) => ({ key, weightPct: round(pct(amount, totalValue), 2) }))
      .sort((a, b) => b.weightPct - a.weightPct);
  };

  return {
    enabled: true,
    decompositionPct: round(pct(decomposedValue, totalValue), 2),
    totalValue: round(totalValue, 2),
    rows,
    bySector: aggregate((row) => row.sector ?? ''),
    byCountry: aggregate((row) => row.country ?? ''),
    vehicles,
    warnings,
  };
}

function holdingInstrumentAsUnderlying(holding: Holding): {
  name: string;
  symbol?: string;
  isin?: string;
  sector?: string;
  country?: string;
} {
  const instrument = holding.instrument;
  return {
    name: instrument.name,
    ...(instrument.symbol ? { symbol: instrument.symbol } : {}),
    ...(instrument.isin ? { isin: instrument.isin } : {}),
    ...(instrument.sector ? { sector: instrument.sector } : {}),
    ...(instrument.country ? { country: instrument.country } : {}),
  };
}
