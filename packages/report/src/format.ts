const numberFormatter = new Intl.NumberFormat('es-ES', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const priceFormatter = new Intl.NumberFormat('es-ES', {
  minimumFractionDigits: 4,
  maximumFractionDigits: 4,
});

export const fmtNumber = (n: number): string => numberFormatter.format(n);
export const fmtPrice = (n: number): string => priceFormatter.format(n);

export const fmtPct = (n: number): string => `${numberFormatter.format(n)} %`;

export const fmtSignedPct = (n: number): string => `${n >= 0 ? '+' : '−'}${numberFormatter.format(Math.abs(n))} %`;

export const fmtSignedNumber = (n: number): string => `${n >= 0 ? '+' : '−'}${numberFormatter.format(Math.abs(n))}`;

export const fmtSignedPp = (n: number): string => `${n >= 0 ? '+' : '−'}${numberFormatter.format(Math.abs(n))} pp`;

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Escapa barras verticales para que un nombre con `|` no rompa una tabla Markdown. */
export function mdCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}
