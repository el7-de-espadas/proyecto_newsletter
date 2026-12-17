import { describe, expect, it } from 'vitest';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ExcelJS from 'exceljs';
import { NewsletterError } from '@nl/domain';
import { XlsxFileSource } from './xlsx-source.js';

async function buildWorkbook(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'nl-xlsx-'));
  const path = join(dir, 'cartera.xlsx');
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Cartera');
  sheet.addRow(['nombre', 'ticker', 'tipo', 'cantidad', 'valor_mercado', 'moneda', 'link']);
  sheet.addRow(['Fondo Renta Fija', 'FX', 'fondo', 1200, 21686.69, 'EUR', 'Ver ficha']);
  sheet.getCell('G2').value = { text: 'Ver ficha', hyperlink: 'https://ejemplo.com/ficha.pdf' };
  await workbook.xlsx.writeFile(path);
  return path;
}

describe('XlsxFileSource', () => {
  it('lee la primera hoja y resuelve hipervínculos a su URL', async () => {
    const path = await buildWorkbook();
    const source = new XlsxFileSource(path);
    const table = await source.read();

    expect(table.headers).toEqual(['nombre', 'ticker', 'tipo', 'cantidad', 'valor_mercado', 'moneda', 'link']);
    expect(table.rows).toHaveLength(1);
    expect(table.rows[0]?.[0]).toBe('Fondo Renta Fija');
    expect(table.rows[0]?.[4]).toBe('21686.69');
    expect(table.rows[0]?.[6]).toBe('https://ejemplo.com/ficha.pdf');
  });

  it('selecciona la hoja por nombre y falla con mensaje útil si no existe', async () => {
    const path = await buildWorkbook();
    const ok = await new XlsxFileSource(path, 'Cartera').read();
    expect(ok.rows).toHaveLength(1);

    const missing = new XlsxFileSource(path, 'Otra');
    await expect(missing.read()).rejects.toBeInstanceOf(NewsletterError);
    await expect(missing.read()).rejects.toThrow(/no tiene la hoja/);
  });

  it('falla claro si el archivo no es un libro válido', async () => {
    const source = new XlsxFileSource('fixtures/plantilla-cartera.csv');
    await expect(source.read()).rejects.toThrow(/No se pudo leer el Excel/);
  });
});
