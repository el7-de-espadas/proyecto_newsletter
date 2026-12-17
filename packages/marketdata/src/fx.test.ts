import { describe, expect, it } from 'vitest';
import { resolveFx } from './fx.js';
import type { PricePoint, QuoteProvider } from './types.js';

function fakeProvider(series: Record<string, Record<string, number>>): QuoteProvider {
  return {
    name: 'fake',
    supports: () => true,
    async getSeries(query) {
      const raw = series[query.symbol];
      if (!raw) return null;
      const points: PricePoint[] = Object.entries(raw)
        .map(([date, close]) => ({ date, close }))
        .sort((a, b) => a.date.localeCompare(b.date));
      return { symbol: query.symbol, currency: 'XXX', points, source: 'fake', quality: 'high' };
    },
  };
}

const window = { start: '2026-12-03', end: '2026-12-10' };

describe('resolveFx', () => {
  it('devuelve 1 cuando la moneda es la misma', async () => {
    const fx = await resolveFx(undefined, 'USD', 'USD', window);
    expect(fx?.start).toBe(1);
    expect(fx?.end).toBe(1);
  });

  it('usa el par directo', async () => {
    const provider = fakeProvider({
      'USDCOP=X': { '2026-12-03': 3495, '2026-12-10': 3490.32 },
    });
    const fx = await resolveFx(provider, 'USD', 'COP', window);
    expect(fx?.pair).toBe('USDCOP=X');
    expect(fx?.inverted).toBe(false);
    expect(fx?.start).toBe(3495);
    expect(fx?.end).toBe(3490.32);
  });

  it('invierte cuando solo existe el par inverso', async () => {
    const provider = fakeProvider({
      'COPUSD=X': { '2026-12-03': 0.000286, '2026-12-10': 0.0002865 },
    });
    const fx = await resolveFx(provider, 'USD', 'COP', window);
    expect(fx?.pair).toBe('COPUSD=X');
    expect(fx?.inverted).toBe(true);
    expect(fx?.start).toBeCloseTo(1 / 0.000286, 2);
  });

  it('devuelve null si no hay ningún par: nunca asume 1', async () => {
    const fx = await resolveFx(fakeProvider({}), 'USD', 'COP', window);
    expect(fx).toBeNull();
    expect(await resolveFx(undefined, 'USD', 'COP', window)).toBeNull();
  });
});
