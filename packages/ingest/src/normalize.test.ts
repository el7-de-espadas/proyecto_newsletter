import { describe, expect, it } from 'vitest';
import { NewsletterError } from '@nl/domain';
import { resolveColumns, toSnapshot } from './normalize.js';

const columns = {
  name: 'nombre',
  symbol: 'ticker',
  kind: 'tipo',
  quantity: 'cantidad',
  value: 'valor_mercado',
  currency: 'moneda',
};

describe('toSnapshot', () => {
  it('normaliza, agrega duplicados y descarta filas sin valor', () => {
    const snapshot = toSnapshot(
      {
        headers: ['nombre', 'ticker', 'tipo', 'cantidad', 'valor_mercado', 'moneda'],
        rows: [
          ['Apple Inc.', 'aapl', 'accion', '10', '1.000,50', 'USD'],
          ['Apple Inc. (2)', 'AAPL', 'accion', '5', '500,00', 'USD'],
          ['Sin precio', 'XYZ', 'accion', '', '', 'USD'],
          ['', '', '', '', '', ''],
        ],
      },
      {
        asOf: '2026-12-10',
        baseCurrency: 'USD',
        portfolioName: 'Test',
        columns,
        source: { kind: 'csv', ref: 'test' },
      },
    );

    expect(snapshot.holdings).toHaveLength(1);
    const holding = snapshot.holdings[0]!;
    expect(holding.instrument.id).toBe('AAPL');
    expect(holding.instrument.kind).toBe('equity');
    expect(holding.quantity).toBe(15);
    expect(holding.value).toBe(1500.5);
    expect(holding.weight).toBe(1);
    expect(snapshot.discarded).toEqual([{ row: 4, reason: 'sin valor de mercado' }]);
    expect(snapshot.warnings.join(' ')).toContain('duplicado');
  });

  it('deriva el valor desde cantidad * precio unitario cuando falta', () => {
    const snapshot = toSnapshot(
      {
        headers: ['nombre', 'ticker', 'cantidad', 'precio', 'moneda'],
        rows: [['Apple', 'AAPL', '10', '163,34', 'USD']],
      },
      {
        asOf: '2026-12-10',
        baseCurrency: 'USD',
        portfolioName: 'Test',
        columns: { name: 'nombre', symbol: 'ticker', quantity: 'cantidad', unitPrice: 'precio', currency: 'moneda' },
        source: { kind: 'csv', ref: 'test' },
      },
    );
    expect(snapshot.holdings[0]?.value).toBe(1633.4);
  });

  it('falla con un mensaje útil cuando no hay columna de valor', () => {
    expect(() =>
      toSnapshot(
        { headers: ['nombre', 'ticker'], rows: [['Apple', 'AAPL']] },
        {
          asOf: '2026-12-10',
          baseCurrency: 'USD',
          portfolioName: 'Test',
          columns: {},
          source: { kind: 'csv', ref: 'test' },
        },
      ),
    ).toThrow(NewsletterError);
  });
});

describe('resolveColumns', () => {
  it('usa alias cuando el mapeo apunta a una columna inexistente y lo avisa', () => {
    const { index, warnings } = resolveColumns(['Nombre del activo', 'Ticker', 'Valor de mercado'], {
      name: 'nombre_del_activo_que_no_existe',
    });
    expect(index.name).toBe(0);
    expect(index.symbol).toBe(1);
    expect(index.value).toBe(2);
    expect(warnings.length).toBeGreaterThan(0);
  });
});
