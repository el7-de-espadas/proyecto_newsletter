/** Conversión tolerante de números de hoja de cálculo a `number`. */

/**
 * Acepta `1234.56`, `1.234,56`, `1,234.56`, `$ 1.234,56`, `(1.234,56)` (negativo),
 * `-1.234,56`, celdas vacías y texto no numérico (devuelve `null`).
 *
 * Ambigüedad documentada: `1.234` se interpreta como decimal (1.234), no como 1234.
 */
export function parseNumber(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (raw === null || raw === undefined) return null;

  let s = String(raw).trim();
  if (s === '') return null;

  let negative = false;
  if (s.startsWith('(') && s.endsWith(')')) {
    negative = true;
    s = s.slice(1, -1);
  }

  // Quita símbolos de moneda, espacios (incluye NBSP) y separadores de miles raros.
  s = s.replace(/[^\d.,\-+]/g, '');
  if (s.startsWith('-')) {
    negative = true;
    s = s.slice(1);
  }
  s = s.replace(/[+-]/g, '');
  if (s === '' || s === '.' || s === ',') return null;

  const commas = (s.match(/,/g) ?? []).length;
  const dots = (s.match(/\./g) ?? []).length;

  if (commas > 0 && dots > 0) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      s = s.replace(/,/g, '');
    }
  } else if (commas > 0) {
    const looksLikeThousands = commas > 1 || (/^-?\d{1,3}(,\d{3})+$/.test(s) && !/,\d{1,2}$/.test(s));
    s = looksLikeThousands ? s.replace(/,/g, '') : s.replace(',', '.');
  } else if (dots > 1) {
    s = s.replace(/\./g, '');
  }

  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return negative ? -n : n;
}

export function round(value: number, decimals = 2): number {
  if (!Number.isFinite(value)) return value;
  const factor = 10 ** decimals;
  const rounded = Math.round((value + Number.EPSILON) * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/** Porcentaje 0..100 redondeado, con guarda para división por cero. */
export function pct(part: number, total: number, decimals = 2): number {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total === 0) return 0;
  return round((part / total) * 100, decimals);
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
