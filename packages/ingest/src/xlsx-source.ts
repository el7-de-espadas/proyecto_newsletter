import ExcelJS from 'exceljs';
import { NewsletterError } from '@nl/domain';
import type { SheetSource, SheetTable } from './types.js';

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

/** Convierte el valor de una celda de ExcelJS a texto (incluye fórmulas y texto enriquecido). */
function valueToText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (value instanceof Date) return value.toISOString().slice(0, 10);

  const obj = asRecord(value);
  if (!obj) return String(value);
  if (typeof obj.hyperlink === 'string' && obj.hyperlink !== '') return obj.hyperlink;
  if (Array.isArray(obj.richText)) {
    return obj.richText
      .map((part) => {
        const r = asRecord(part);
        return typeof r?.text === 'string' ? r.text : '';
      })
      .join('');
  }
  if ('result' in obj) return valueToText(obj.result);
  if (typeof obj.text === 'string') return obj.text;
  return '';
}

function hyperlinkAddress(cell: ExcelJS.Cell): string {
  const raw = (cell as unknown as { hyperlink?: unknown }).hyperlink;
  if (typeof raw === 'string') return raw;
  const obj = asRecord(raw);
  if (!obj) return '';
  for (const key of ['hyperlink', 'target', 'address']) {
    const value = obj[key];
    if (typeof value === 'string' && value !== '') return value;
  }
  return '';
}

/**
 * Texto de la celda. Si la celda es un hipervínculo con texto visible distinto de la URL
 * (típico en la columna `link`: "Ver ficha" → https://…), devuelve la URL.
 */
function cellText(cell: ExcelJS.Cell): string {
  const text = valueToText(cell.value);
  const address = hyperlinkAddress(cell);
  if (address !== '' && /^https?:\/\//i.test(address) && !/^https?:\/\//i.test(text)) {
    return address;
  }
  return text;
}

/** Libro de Excel (.xlsx/.xlsm) como origen del portafolio. */
export class XlsxFileSource implements SheetSource {
  readonly name = 'xlsx' as const;
  readonly ref: string;

  constructor(
    private readonly filePath: string,
    private readonly sheetName?: string,
  ) {
    this.ref = sheetName ? `${filePath}#${sheetName}` : filePath;
  }

  async read(): Promise<SheetTable> {
    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.readFile(this.filePath);
    } catch (error) {
      throw new NewsletterError(
        `No se pudo leer el Excel ${this.filePath}: ${(error as Error).message}`,
        'INGEST',
      );
    }

    const sheet = this.sheetName ? workbook.getWorksheet(this.sheetName) : workbook.worksheets[0];
    if (!sheet) {
      const names = workbook.worksheets.map((w) => w.name).join(', ');
      throw new NewsletterError(
        `El libro ${this.filePath} no tiene la hoja "${this.sheetName ?? '(primera)'}". Hojas: ${names}`,
        'INGEST',
      );
    }

    const matrix: string[][] = [];
    sheet.eachRow({ includeEmpty: false }, (row) => {
      const width = Math.max(sheet.columnCount, row.cellCount);
      const cells: string[] = [];
      for (let c = 1; c <= width; c += 1) cells.push(cellText(row.getCell(c)).trim());
      while (cells.length > 0 && cells[cells.length - 1] === '') cells.pop();
      if (cells.some((cell) => cell !== '')) matrix.push(cells);
    });

    const headers = matrix[0];
    if (!headers || headers.length === 0) {
      throw new NewsletterError(`La hoja ${sheet.name} de ${this.filePath} está vacía`, 'INGEST');
    }
    const rows = matrix.slice(1).map((row) => {
      const copy = row.slice(0, headers.length);
      while (copy.length < headers.length) copy.push('');
      return copy;
    });

    return { headers, rows };
  }
}
