import { describe, expect, it } from 'vitest';
import { parseNumber, pct, round } from './numbers.js';

describe('parseNumber', () => {
  it('acepta números planos', () => {
    expect(parseNumber(1500)).toBe(1500);
    expect(parseNumber('1500')).toBe(1500);
    expect(parseNumber(' 1500.25 ')).toBe(1500.25);
  });

  it('entiende formato español y formato inglés', () => {
    expect(parseNumber('1.234,56')).toBe(1234.56);
    expect(parseNumber('1,234.56')).toBe(1234.56);
    expect(parseNumber('1.234.567,89')).toBe(1234567.89);
    expect(parseNumber('1,234,567.89')).toBe(1234567.89);
  });

  it('limpia símbolos de moneda y negativos contables', () => {
    expect(parseNumber('$ 1.234,56')).toBe(1234.56);
    expect(parseNumber('EUR 12,5')).toBe(12.5);
    expect(parseNumber('(1.234,56)')).toBe(-1234.56);
    expect(parseNumber('-1.234,56')).toBe(-1234.56);
  });

  it('devuelve null cuando no hay número', () => {
    expect(parseNumber('')).toBeNull();
    expect(parseNumber('   ')).toBeNull();
    expect(parseNumber('n/a')).toBeNull();
    expect(parseNumber(undefined)).toBeNull();
    expect(parseNumber(Number.NaN)).toBeNull();
  });

  it('interpreta "1,234" como miles y "12,5" como decimal', () => {
    expect(parseNumber('1,234')).toBe(1234);
    expect(parseNumber('12,5')).toBe(12.5);
  });
});

describe('round y pct', () => {
  it('redondea sin arrastrar -0', () => {
    expect(round(1.005, 2)).toBe(1.01);
    expect(round(-0.0001, 2)).toBe(0);
  });

  it('calcula porcentajes con guarda de cero', () => {
    expect(pct(25, 200)).toBe(12.5);
    expect(pct(1, 0)).toBe(0);
  });
});
