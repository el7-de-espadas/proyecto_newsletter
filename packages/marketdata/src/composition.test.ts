import { describe, expect, it } from 'vitest';
import { normalizeComposition } from './composition.js';

describe('normalizeComposition', () => {
  it('cierra el resto cuando la fuente publica solo las mayores posiciones', () => {
    const composition = normalizeComposition(
      'IWDA.AS',
      [
        { name: 'Apple Inc.', weight: 5 },
        { name: 'Microsoft Corp.', weight: 4 },
      ],
      { source: 'test' },
    );
    expect(composition.entries.at(-1)?.name).toBe('Resto del vehículo (IWDA.AS)');
    expect(composition.entries.at(-1)?.weight).toBe(91);
    expect(composition.entries.reduce((acc, e) => acc + e.weight, 0)).toBe(100);
    expect(composition.notes.join(' ')).toContain('Composición parcial');
  });

  it('normaliza cuando los pesos se pasan de 100', () => {
    const composition = normalizeComposition(
      'X',
      [
        { name: 'A', weight: 80 },
        { name: 'B', weight: 80 },
      ],
      { source: 'test' },
    );
    expect(composition.entries.reduce((acc, e) => acc + e.weight, 0)).toBeCloseTo(100, 6);
    expect(composition.notes.join(' ')).toContain('se normalizan');
  });

  it('descarta pesos inválidos y marca composición vacía', () => {
    const composition = normalizeComposition('X', [{ name: 'A', weight: 0 }], { source: 'test' });
    expect(composition.entries).toHaveLength(0);
    expect(composition.notes.join(' ')).toContain('vacía');
  });
});
