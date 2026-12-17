import { parseNumber } from '@nl/domain';
import type { ParsedFactsheet } from './types.js';

const MONTHS: Record<string, string> = {
  enero: '01', febrero: '02', marzo: '03', abril: '04', mayo: '05', junio: '06',
  julio: '07', agosto: '08', septiembre: '09', setiembre: '09', octubre: '10', noviembre: '11', diciembre: '12',
};

const CURRENCIES = /\b(USD|EUR|COP|GBP|CHF|JPY|MXN|PEN|CLP|BRL|CAD|AUD|SEK|NOK|DKK)\b/;

function stripDiacritics(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function normalizeSpaces(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function parseDate(text: string): string | undefined {
  const iso = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;

  const dmy = text.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      return `${dmy[3]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  const long = stripDiacritics(text.toLowerCase()).match(
    /\b(\d{1,2})\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\s+de\s+(\d{4})\b/,
  );
  if (long) {
    const month = MONTHS[long[2] ?? ''];
    if (month) return `${long[3]}-${month}-${String(Number(long[1])).padStart(2, '0')}`;
  }
  return undefined;
}

const NAV_KEYWORDS = /(valor\s+liquidativo|valor\s+de\s+la\s+participacion|\bvl\b|\bnav\b|net\s+asset\s+value)/i;

function findNav(
  lines: string[],
): { value: number; lineIndex: number } | undefined {
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    const norm = stripDiacritics(line);
    if (!NAV_KEYWORDS.test(norm)) continue;
    const match = norm.match(
      /(?:valor\s+liquidativo|valor\s+de\s+la\s+participacion|\bvl\b|\bnav\b|net\s+asset\s+value)[^0-9]{0,30}([0-9][0-9.,]*)/i,
    );
    if (!match) continue;
    const raw = match[1] ?? '';
    if (/\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}/.test(raw)) continue;
    // Si justo después del número viene una fecha ("VL a 10/12/2026"), no es el VL.
    const after = norm.slice((match.index ?? 0) + match[0].length);
    if (/^\s*[/.-]\s*\d{1,2}\s*[/.-]/.test(after)) continue;
    const value = parseNumber(raw);
    if (value !== null && value > 0) return { value, lineIndex: i };
  }
  return undefined;
}

interface CompositionCandidate {
  entries: Array<{ name: string; weight: number; symbol?: string; isin?: string }>;
  sum: number;
  startLine: number;
}

const NOT_A_HOLDING = /^(total|subtotal|peso|weight|%|participacion|patrimonio|fecha|vl|nav|valor liquidativo|rentabilidad)/i;

function parseCompositionEntry(line: string): { name: string; weight: number } | null {
  const cleaned = line.replace(/\s*\|\s*$/, '').trim();

  // "Nombre ... 5,97 %"  (con separador opcional | ; tab antes del peso)
  let match = cleaned.match(/^(.{2,90}?)[\s|;]+([0-9]{1,3}(?:[.,][0-9]{1,3})?)\s?%/);
  if (!match) {
    // "5,97 % Nombre ..."
    match = cleaned.match(/^([0-9]{1,3}(?:[.,][0-9]{1,3})?)\s?%\s+(.{2,90})$/);
    if (match) {
      const weight = parseNumber(match[1] ?? '');
      const name = normalizeSpaces(match[2] ?? '');
      if (weight === null || weight <= 0 || weight > 100 || !/[a-zA-Z]{2}/.test(name)) return null;
      if (NOT_A_HOLDING.test(stripDiacritics(name))) return null;
      return { name, weight };
    }
    return null;
  }

  const name = normalizeSpaces(match[1] ?? '').replace(/[\s|;:.-]+$/, '');
  const weight = parseNumber(match[2] ?? '');
  if (weight === null || weight <= 0 || weight > 100) return null;
  if (!/[a-zA-Z]{2}/.test(name)) return null;
  if (NOT_A_HOLDING.test(stripDiacritics(name))) return null;
  return { name, weight };
}

function findComposition(lines: string[]): CompositionCandidate | undefined {
  const blocks: CompositionCandidate[] = [];
  let current: CompositionCandidate | null = null;
  let gaps = 0;

  const flush = (): void => {
    if (current && current.entries.length >= 3 && current.sum >= 5 && current.sum <= 100.5) {
      blocks.push(current);
    }
    current = null;
    gaps = 0;
  };

  lines.forEach((line, index) => {
    const entry = parseCompositionEntry(line);
    if (entry) {
      const isin = line.match(/\b([A-Z]{2}[A-Z0-9]{9}[0-9])\b/)?.[1];
      const symbolMatch = line.match(/\(([A-Z][A-Z0-9.\-]{0,11})\)/)?.[1];
      const symbol = symbolMatch && /[A-Z]/.test(symbolMatch) ? symbolMatch : undefined;

      // El nombre se guarda limpio: sin el ticker entre paréntesis ni el ISIN.
      let cleanName = entry.name;
      if (symbol) cleanName = cleanName.replace(`(${symbol})`, '').trim();
      if (isin) cleanName = cleanName.replace(isin, '').trim();
      cleanName = cleanName.replace(/[\s|;,.-]+$/, '').trim();

      const full = {
        ...entry,
        name: cleanName || entry.name,
        ...(isin ? { isin } : {}),
        ...(symbol ? { symbol } : {}),
      };
      if (!current) current = { entries: [], sum: 0, startLine: index };
      current.entries.push(full);
      current.sum = Math.round((current.sum + full.weight) * 1000) / 1000;
      gaps = 0;
    } else if (current) {
      gaps += 1;
      if (gaps >= 2) flush();
    }
  });
  flush();

  if (blocks.length === 0) return undefined;
  // El bloque de holdings es el que más peso suma; si empatan, el de más líneas.
  return blocks.sort((a, b) => b.sum - a.sum || b.entries.length - a.entries.length)[0];
}

/**
 * Parser genérico de fichas técnicas: busca el VL y, si hay una tabla de composición
 * con al menos 3 líneas y pesos razonables, la devuelve. Es deliberadamente conservador:
 * si no está seguro, devuelve vacío y lo dice en `notes`.
 */
export function parseFactsheet(text: string): ParsedFactsheet {
  const lines = text
    .split(/\r?\n/)
    .map(normalizeSpaces)
    .filter((line) => line !== '');

  const notes: string[] = [];
  const warnings: string[] = [];

  const nav = findNav(lines);
  let navResult: ParsedFactsheet['nav'];
  if (nav) {
    const navLine = lines[nav.lineIndex] ?? '';
    const date = parseDate(navLine) ?? parseDate(lines[nav.lineIndex + 1] ?? '') ?? parseDate(text);
    const currency = navLine.match(CURRENCIES)?.[1] ?? text.match(CURRENCIES)?.[1];
    navResult = {
      value: nav.value,
      ...(currency ? { currency } : {}),
      ...(date ? { date } : {}),
    };
    notes.push(`VL detectado: ${nav.value}${currency ? ` ${currency}` : ''}${date ? ` (${date})` : ' (sin fecha)'}`);
    if (!date) warnings.push('VL sin fecha en la ficha: se usará la fecha del run');
  } else {
    notes.push('No se encontró VL en la ficha');
  }

  const compositionBlock = findComposition(lines);
  if (compositionBlock) {
    notes.push(
      `Composición detectada: ${compositionBlock.entries.length} líneas, suma ${compositionBlock.sum.toFixed(2)} %`,
    );
    if (compositionBlock.sum > 100.5) {
      warnings.push(`Los pesos de la ficha suman ${compositionBlock.sum.toFixed(2)} %, se normalizarán`);
    }
  } else {
    notes.push('No se detectó tabla de composición en la ficha');
  }

  return {
    ...(navResult ? { nav: navResult } : {}),
    composition: compositionBlock?.entries ?? [],
    notes,
    warnings,
  };
}
