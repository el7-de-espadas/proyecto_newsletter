import { describe, expect, it } from 'vitest';
import { parseFactsheet } from './factsheet.js';

const TABLE_FICHA = `Fondo Renta Fija Global (ES0113900J37)
Ficha técnica mensual · Fecha: 10/12/2026
Valor liquidativo | 15,42 EUR
Patrimonio | 412,5 M EUR
Emisor | Peso
Bono España 2032 | 30,00 %
Bono Francia 2034 | 25,00 %
Bono Italia 2033 | 20,00 %
Bono Alemania 2035 | 15,00 %
Total | 100,00 %`;

describe('parseFactsheet', () => {
  it('detecta VL, moneda, fecha y composición de una tabla', () => {
    const parsed = parseFactsheet(TABLE_FICHA);
    expect(parsed.nav).toEqual({ value: 15.42, currency: 'EUR', date: '2026-12-10' });
    expect(parsed.composition).toHaveLength(4);
    expect(parsed.composition[0]).toEqual({ name: 'Bono España 2032', weight: 30 });
    expect(parsed.composition.reduce((acc, e) => acc + e.weight, 0)).toBe(90);
    expect(parsed.notes.join(' ')).toContain('VL detectado');
    expect(parsed.notes.join(' ')).toContain('suma 90.00 %');
  });

  it('entiende el formato inglés con NAV y pesos al inicio de línea', () => {
    const text = `Global Equity Fund
NAV 123.45 USD
As of 2026-11-30
5.97 % Apple Inc (AAPL)
4.03 % NVIDIA Corp (NVDA)
3.97 % Microsoft Corp (MSFT)
Rest of portfolio 86.03 %`;
    const parsed = parseFactsheet(text);
    expect(parsed.nav?.value).toBe(123.45);
    expect(parsed.nav?.currency).toBe('USD');
    expect(parsed.nav?.date).toBe('2026-11-30');
    expect(parsed.composition).toHaveLength(4);
    expect(parsed.composition[0]?.symbol).toBe('AAPL');
    expect(parsed.composition[1]?.name).toBe('NVIDIA Corp');
  });

  it('extrae ISIN y símbolo cuando aparecen en la línea', () => {
    const text = `Composición
Apple Inc. (AAPL) US0378331005 | 5,00 %
Microsoft Corp. (MSFT) US5949181045 | 4,00 %
NVIDIA Corp. (NVDA) US67066G1040 | 3,00 %`;
    const parsed = parseFactsheet(text);
    expect(parsed.composition[0]?.symbol).toBe('AAPL');
    expect(parsed.composition[0]?.isin).toBe('US0378331005');
  });

  it('no inventa composición si no hay una tabla con al menos 3 líneas', () => {
    const parsed = parseFactsheet('Fondo X\nValor liquidativo 10,5 EUR\nBono A 40 %');
    expect(parsed.composition).toHaveLength(0);
    expect(parsed.notes.join(' ')).toContain('No se detectó tabla de composición');
  });

  it('no confunde una fecha con el VL', () => {
    const parsed = parseFactsheet('Fondo X\nVL a 10/12/2026');
    expect(parsed.nav).toBeUndefined();
  });

  it('fecha larga en español', () => {
    const parsed = parseFactsheet('Valor liquidativo 15,42 EUR\nFecha: 3 de diciembre de 2026');
    expect(parsed.nav?.date).toBe('2026-12-03');
  });
});
