import { readFile } from 'node:fs/promises';
import { NewsletterError } from '@nl/domain';
import { parseCsv, toTable } from './csv.js';
import type { SheetSource, SheetTable } from './types.js';

/** CSV/XLSX exportado a mano desde el sheet. Funciona sin credenciales. */
export class CsvFileSource implements SheetSource {
  readonly name = 'csv' as const;
  readonly ref: string;

  constructor(private readonly filePath: string, private readonly delimiter?: string) {
    this.ref = filePath;
  }

  async read(): Promise<SheetTable> {
    let text: string;
    try {
      text = await readFile(this.filePath, 'utf8');
    } catch (error) {
      throw new NewsletterError(
        `No se pudo leer el CSV ${this.filePath}: ${(error as Error).message}`,
        'INGEST',
      );
    }
    const table = toTable(parseCsv(text, this.delimiter));
    if (table.headers.length === 0) {
      throw new NewsletterError(`El CSV ${this.filePath} no tiene encabezados`, 'INGEST');
    }
    return table;
  }
}

/** Tabla ya en memoria (fixtures y pruebas). */
export class InMemorySource implements SheetSource {
  readonly name = 'fixtures' as const;

  constructor(private readonly table: SheetTable, readonly ref = 'in-memory') {}

  async read(): Promise<SheetTable> {
    return this.table;
  }
}
