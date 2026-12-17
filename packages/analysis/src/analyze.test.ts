import { describe, expect, it } from 'vitest';
import { PortfolioSnapshotSchema, type ResolvedQuote } from '@nl/domain';
import { analyze } from './analyze.js';
import { buildWindow } from './window.js';

const snapshot = PortfolioSnapshotSchema.parse({
  asOf: '2026-12-10',
  baseCurrency: 'EUR',
  portfolioName: 'Test',
  source: { kind: 'csv', ref: 'test' },
  holdings: [
    {
      instrument: { id: 'A', name: 'Acción A', kind: 'equity', symbol: 'A', currency: 'EUR', sector: 'Tecnología', country: 'ES' },
      quantity: 10,
      value: 1000,
      unitPrice: 100,
      weight: 0.4,
    },
    {
      instrument: { id: 'B', name: 'Acción B', kind: 'equity', symbol: 'B', currency: 'EUR', sector: 'Energía', country: 'ES' },
      quantity: 10,
      value: 1000,
      unitPrice: 100,
      weight: 0.4,
    },
    {
      instrument: { id: 'F', name: 'Fondo F', kind: 'fund', isin: 'ES0000000001', currency: 'EUR', assetClass: 'Renta fija' },
      quantity: 5,
      value: 500,
      unitPrice: 100,
      weight: 0.2,
    },
  ],
});

const quotes: ResolvedQuote[] = [
  {
    instrumentId: 'A',
    status: 'resolved',
    startPrice: 100,
    endPrice: 110,
    startDate: '2026-12-03',
    endDate: '2026-12-10',
    periodReturnPct: 10,
    currency: 'EUR',
    source: 'yahoo',
    quality: 'high',
    notes: [],
  },
  {
    instrumentId: 'B',
    status: 'resolved',
    startPrice: 100,
    endPrice: 95,
    startDate: '2026-12-03',
    endDate: '2026-12-10',
    periodReturnPct: -5,
    currency: 'EUR',
    source: 'yahoo',
    quality: 'high',
    notes: [],
  },
  {
    instrumentId: 'F',
    status: 'unresolved',
    currency: 'EUR',
    notes: ['sin proveedor que resuelva el ISIN'],
  },
];

describe('analyze', () => {
  const analysis = analyze(snapshot, quotes, {
    window: buildWindow('2026-12-10', 7),
    topMovers: 5,
    baseCurrency: 'EUR',
  });

  it('calcula retorno y contribución del periodo', () => {
    expect(analysis.totals.startValue).toBe(2000);
    expect(analysis.totals.endValue).toBe(2050);
    expect(analysis.totals.absoluteChange).toBe(50);
    expect(analysis.totals.periodReturnPct).toBe(2.5);
  });

  it('excluye del cálculo las posiciones sin precio y reporta cobertura', () => {
    expect(analysis.totals.positionsResolved).toBe(2);
    expect(analysis.totals.positionsTotal).toBe(3);
    expect(analysis.totals.coveragePct).toBe(80);
    expect(analysis.unresolved).toEqual([
      { instrumentId: 'F', name: 'Fondo F', reason: 'sin proveedor que resuelva el ISIN', weightPct: 20 },
    ]);
  });

  it('separa aportes y lastres', () => {
    expect(analysis.gainers.map((m) => m.instrumentId)).toEqual(['A']);
    expect(analysis.losers.map((m) => m.instrumentId)).toEqual(['B']);
    expect(analysis.gainers[0]?.contributionPct).toBe(5);
    expect(analysis.losers[0]?.contributionPct).toBe(-2.5);
  });

  it('agrupa por dimensión sumando pesos al 100 %', () => {
    const sectorTotal = analysis.breakdowns.bySector.reduce((acc, row) => acc + row.weightPct, 0);
    expect(Math.round(sectorTotal)).toBe(100);
    expect(analysis.breakdowns.byAssetClass.map((r) => r.key)).toContain('Renta fija');
  });

  it('calcula concentración', () => {
    expect(analysis.concentration.top5Pct).toBe(100);
    expect(analysis.concentration.hhi).toBeCloseTo(0.36, 4);
  });

  it('produce highlights sin datos inventados', () => {
    expect(analysis.highlights.join(' ')).toContain('2,50');
    expect(analysis.highlights.join(' ')).toContain('sin precio');
  });
});
