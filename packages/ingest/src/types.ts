/** Tabla cruda leída del sheet: encabezados + filas, todo texto. */
export interface SheetTable {
  headers: string[];
  rows: string[][];
}

/** Origen del portafolio. Un solo método: leer y devolver la tabla tal cual. */
export interface SheetSource {
  readonly name: 'fixtures' | 'csv' | 'xlsx' | 'gsheets';
  readonly ref: string;
  read(): Promise<SheetTable>;
}
