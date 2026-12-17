import { describe, expect, it } from 'vitest';
import { PortfolioSnapshotSchema, type VehicleComposition } from '@nl/domain';
import { buildLookThrough } from './lookthrough.js';

const snapshot = PortfolioSnapshotSchema.parse({
  asOf: '2026-12-10',
  baseCurrency: 'USD',
  portfolioName: 'Test',
  source: { kind: 'csv', ref: 'test' },
  holdings: [
    {
      instrument: { id: 'AAPL', name: 'Apple Inc.', kind: 'equity', symbol: 'AAPL', currency: 'USD', sector: 'Tecnología', country: 'US' },
      quantity: 1,
      value: 100,
      weight: 0.5,
    },
    {
      instrument: { id: 'IWDA.AS', name: 'iShares Core MSCI World', kind: 'etf', symbol: 'IWDA.AS', currency: 'EUR' },
      quantity: 1,
      value: 100,
      weight: 0.5,
    },
  ],
});

const composition: VehicleComposition = {
  vehicleId: 'IWDA.AS',
  source: 'test',
  entries: [
    { name: 'Apple Inc.', symbol: 'AAPL', weight: 50, sector: 'Tecnología', country: 'US' },
    { name: 'Microsoft Corp.', symbol: 'MSFT', weight: 50, sector: 'Tecnología', country: 'US' },
  ],
  notes: [],
};

describe('buildLookThrough', () => {
  it('consolida posición directa + composición del vehículo', () => {
    const lt = buildLookThrough(snapshot, new Map([['IWDA.AS', composition]]), { maxRows: 10 });

    expect(lt.decompositionPct).toBe(50);
    expect(lt.totalValue).toBe(200);

    const apple = lt.rows.find((r) => r.name === 'Apple Inc.');
    expect(apple).toBeDefined();
    expect(apple?.directPct).toBe(50);
    expect(apple?.viaVehiclesPct).toBe(25);
    expect(apple?.effectivePct).toBe(75);
    expect(apple?.vehicles).toEqual(['IWDA.AS']);

    const microsoft = lt.rows.find((r) => r.name === 'Microsoft Corp.');
    expect(microsoft?.effectivePct).toBe(25);

    const total = lt.rows.reduce((acc, r) => acc + r.effectivePct, 0);
    expect(Math.round(total)).toBe(100);
  });

  it('suma al 100 % por sector y país', () => {
    const lt = buildLookThrough(snapshot, new Map([['IWDA.AS', composition]]), { maxRows: 10 });
    expect(lt.bySector[0]?.key).toBe('Tecnología');
    expect(lt.bySector[0]?.weightPct).toBe(100);
    expect(lt.byCountry[0]?.key).toBe('US');
  });

  it('sin composición cuenta el vehículo como posición directa y lo advierte', () => {
    const lt = buildLookThrough(snapshot, new Map([['IWDA.AS', null]]), { maxRows: 10 });
    expect(lt.decompositionPct).toBe(0);
    const etf = lt.rows.find((r) => r.name === 'iShares Core MSCI World');
    expect(etf?.directPct).toBe(50);
    expect(lt.warnings.join(' ')).toContain('sin composición conocida');
  });

  it('agrupa la cola en una fila de "Otros subyacentes"', () => {
    const many: VehicleComposition = {
      vehicleId: 'BIG',
      source: 'test',
      entries: Array.from({ length: 30 }, (_, i) => ({ name: `Subyacente ${i + 1}`, weight: 100 / 30 })),
      notes: [],
    };
    const lt = buildLookThrough(snapshot, new Map([['IWDA.AS', many]]), { maxRows: 5 });
    expect(lt.rows).toHaveLength(6);
    expect(lt.rows.at(-1)?.name).toContain('Otros subyacentes');
    const total = lt.rows.reduce((acc, r) => acc + r.effectivePct, 0);
    expect(Math.round(total)).toBe(100);
  });
});
