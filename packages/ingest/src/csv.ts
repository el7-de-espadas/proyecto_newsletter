/** Parser CSV propio: sin dependencias y tolerante a Excel en español (`;` y coma decimal). */

/** Detecta el separador contando ocurrencias fuera de comillas en las primeras líneas. */
export function detectDelimiter(text: string): string {
  const sample = text.split(/\r?\n/).slice(0, 5).join('\n');
  const candidates = [';', ',', '\t', '|'];
  let best = ',';
  let bestCount = -1;
  for (const candidate of candidates) {
    let count = 0;
    let inQuotes = false;
    for (let i = 0; i < sample.length; i += 1) {
      const ch = sample[i];
      if (ch === '"') inQuotes = !inQuotes;
      else if (ch === candidate && !inQuotes) count += 1;
    }
    if (count > bestCount) {
      bestCount = count;
      best = candidate;
    }
  }
  return best;
}

/** Parsea CSV/TSV respetando comillas dobles escapadas (`""`) y saltos de línea internos. */
export function parseCsv(text: string, delimiter?: string): string[][] {
  const body = text.replace(/^\uFEFF/, '');
  const sep = delimiter ?? detectDelimiter(body);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  const pushField = (): void => {
    row.push(field);
    field = '';
  };
  const pushRow = (): void => {
    pushField();
    rows.push(row);
    row = [];
  };

  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (inQuotes) {
      if (ch === '"') {
        if (body[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === sep) {
      pushField();
    } else if (ch === '\n') {
      pushRow();
    } else if (ch === '\r') {
      // se ignora; el \n siguiente cierra la fila
    } else {
      field += ch;
    }
  }

  if (field !== '' || row.length > 0) pushRow();

  // Descarta filas completamente vacías (típicas al final del export).
  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

/** Convierte matriz a tabla con encabezados y filas de igual longitud. */
export function toTable(matrix: string[][]): { headers: string[]; rows: string[][] } {
  const headerRow = matrix[0] ?? [];
  const headers = headerRow.map((h) => h.trim());
  const width = headers.length;
  const rows = matrix.slice(1).map((r) => {
    const copy = r.slice(0, width);
    while (copy.length < width) copy.push('');
    return copy;
  });
  return { headers, rows };
}
