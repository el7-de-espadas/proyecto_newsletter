import { describe, expect, it } from 'vitest';
import { detectDelimiter, parseCsv, toTable } from './csv.js';

describe('detectDelimiter', () => {
  it('reconoce el punto y coma de Excel en español', () => {
    expect(detectDelimiter('nombre;valor\nApple;1.234,56\n')).toBe(';');
  });

  it('reconoce la coma', () => {
    expect(detectDelimiter('nombre,valor\nApple,1234.56\n')).toBe(',');
  });

  it('ignora separadores dentro de comillas', () => {
    expect(detectDelimiter('nombre;valor\n"Apple, Inc.";1000\n')).toBe(';');
  });
});

describe('parseCsv', () => {
  it('parsea filas y comillas escapadas', () => {
    const rows = parseCsv('a;b\n1;"x;y"\n"di ""hola""";3\n');
    expect(rows).toEqual([
      ['a', 'b'],
      ['1', 'x;y'],
      ['di "hola"', '3'],
    ]);
  });

  it('quita el BOM y descarta líneas vacías', () => {
    const rows = parseCsv('\uFEFFa,b\n1,2\n\n,\n');
    expect(rows).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('mantiene saltos de línea dentro de comillas', () => {
    const rows = parseCsv('a,b\n"linea1\nlinea2",2');
    expect(rows[1]?.[0]).toBe('linea1\nlinea2');
  });
});

describe('toTable', () => {
  it('normaliza filas cortas al ancho del encabezado', () => {
    const table = toTable([
      ['nombre', 'valor', 'moneda'],
      ['Apple', '1000'],
    ]);
    expect(table.headers).toEqual(['nombre', 'valor', 'moneda']);
    expect(table.rows[0]).toEqual(['Apple', '1000', '']);
  });
});
