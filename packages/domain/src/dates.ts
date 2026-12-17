/** Fechas en ISO `YYYY-MM-DD`, siempre en UTC para que el corte semanal no se mueva. */

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function parseIsoDate(iso: string): Date {
  if (!isIsoDate(iso)) throw new Error(`Fecha ISO inválida: ${iso}`);
  return new Date(`${iso}T00:00:00Z`);
}

export function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  const d = parseIsoDate(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return toIsoDate(d);
}

/** "Hoy" en la zona horaria del usuario, sin depender de la TZ del runner. */
export function todayIn(timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function isWeekend(iso: string): boolean {
  const day = parseIsoDate(iso).getUTCDay();
  return day === 0 || day === 6;
}

const MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

/** Etiqueta legible: "Semana del 3 al 10 de diciembre de 2026". */
export function humanRangeLabel(start: string, end: string): string {
  const a = parseIsoDate(start);
  const b = parseIsoDate(end);
  const sameMonth = a.getUTCMonth() === b.getUTCMonth() && a.getUTCFullYear() === b.getUTCFullYear();
  const monthA = MESES[a.getUTCMonth()] ?? '';
  const monthB = MESES[b.getUTCMonth()] ?? '';
  if (sameMonth) {
    return `Semana del ${a.getUTCDate()} al ${b.getUTCDate()} de ${monthB} de ${b.getUTCFullYear()}`;
  }
  return `Del ${a.getUTCDate()} de ${monthA} al ${b.getUTCDate()} de ${monthB} de ${b.getUTCFullYear()}`;
}
