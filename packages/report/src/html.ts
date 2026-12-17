import type { BreakdownRow, Mover, PeriodAnalysis } from '@nl/domain';
import {
  escapeHtml,
  fmtNumber,
  fmtPct,
  fmtPrice,
  fmtSignedNumber,
  fmtSignedPct,
  fmtSignedPp,
} from './format.js';
import type { NewsletterDocument, NewsletterMeta } from './json.js';

const STYLES = `
  body { font-family: -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif; color: #1f2933; margin: 0; padding: 32px; background: #f7f9fb; }
  .wrap { max-width: 920px; margin: 0 auto; background: #fff; border-radius: 8px; padding: 32px 40px; box-shadow: 0 1px 3px rgba(16,24,40,.08); }
  h1 { font-size: 26px; margin: 0 0 8px; }
  h2 { font-size: 18px; margin: 32px 0 12px; border-bottom: 1px solid #e4e7eb; padding-bottom: 6px; }
  h3 { font-size: 15px; margin: 20px 0 8px; color: #3e4c59; }
  .meta { color: #616e7c; font-size: 13px; margin-bottom: 24px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; margin: 8px 0 16px; }
  th, td { padding: 6px 8px; border-bottom: 1px solid #eef1f4; text-align: left; }
  th { background: #f5f7fa; font-weight: 600; }
  td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
  .pos { color: #0b7a3e; }
  .neg { color: #b42318; }
  ul { padding-left: 20px; }
  .warn { background: #fff8e6; border-left: 3px solid #f0b429; padding: 12px 16px; font-size: 13px; }
`;

const cls = (value: number): string => (value >= 0 ? 'pos' : 'neg');

function moverTable(rows: Mover[]): string {
  if (rows.length === 0) return '<p><em>Sin movimientos en este grupo.</em></p>';
  const head = `<tr><th>Posición</th><th class="num">Peso</th><th class="num">Inicio</th><th class="num">Fin</th><th class="num">Retorno</th><th class="num">Aporte</th><th>Fuente</th></tr>`;
  const body = rows
    .map(
      (row) => `<tr>
      <td>${escapeHtml(row.name)}</td>
      <td class="num">${fmtPct(row.weightPct)}</td>
      <td class="num">${fmtPrice(row.startPrice)}</td>
      <td class="num">${fmtPrice(row.endPrice)}</td>
      <td class="num ${cls(row.periodReturnPct)}">${fmtSignedPct(row.periodReturnPct)}</td>
      <td class="num ${cls(row.contributionPct)}">${fmtSignedPp(row.contributionPct)}</td>
      <td>${escapeHtml(row.source)}/${escapeHtml(row.quality)}</td>
    </tr>`,
    )
    .join('');
  return `<table><thead>${head}</thead><tbody>${body}</tbody></table>`;
}

function breakdownTable(rows: BreakdownRow[]): string {
  if (rows.length === 0) return '<p><em>Sin datos.</em></p>';
  const head = `<tr><th>Dimensión</th><th class="num">Peso</th><th class="num">Retorno</th><th class="num">Aporte</th><th class="num">Posiciones</th></tr>`;
  const body = rows
    .map(
      (row) => `<tr>
      <td>${escapeHtml(row.key)}</td>
      <td class="num">${fmtPct(row.weightPct)}</td>
      <td class="num ${cls(row.periodReturnPct)}">${fmtSignedPct(row.periodReturnPct)}</td>
      <td class="num ${cls(row.contributionPct)}">${fmtSignedPp(row.contributionPct)}</td>
      <td class="num">${row.positions}</td>
    </tr>`,
    )
    .join('');
  return `<table><thead>${head}</thead><tbody>${body}</tbody></table>`;
}

export function renderHtml(doc: NewsletterDocument, analysis: PeriodAnalysis, meta: NewsletterMeta): string {
  const t = analysis.totals;
  const highlights = doc.highlights.map((h) => `<li>${escapeHtml(h)}</li>`).join('');
  const summaryData: Array<[string, string]> = [
    ['Valor al inicio del periodo', fmtNumber(t.startValue)],
    ['Valor al cierre del periodo', fmtNumber(t.endValue)],
    ['Variación absoluta', fmtSignedNumber(t.absoluteChange)],
    ['Rentabilidad del periodo', fmtSignedPct(t.periodReturnPct)],
    ['Cobertura de precios', fmtPct(t.coveragePct)],
    ['Posiciones con precio', `${t.positionsResolved} de ${t.positionsTotal}`],
  ];
  const summaryRows = summaryData
    .map(([label, value]) => `<tr><td>${escapeHtml(label)}</td><td class="num">${escapeHtml(value)}</td></tr>`)
    .join('');

  const section = (title: string, rows: BreakdownRow[]): string =>
    `<h3>${escapeHtml(title)}</h3>${breakdownTable(rows)}`;

  const unresolved =
    doc.unresolved.length === 0
      ? ''
      : `<h2>Posiciones sin precio</h2><table><thead><tr><th>Posición</th><th class="num">Peso</th><th>Motivo</th></tr></thead><tbody>${doc.unresolved
          .map(
            (item) =>
              `<tr><td>${escapeHtml(item.name)}</td><td class="num">${fmtPct(item.weightPct)}</td><td>${escapeHtml(item.reason)}</td></tr>`,
          )
          .join('')}</tbody></table>`;

  const displayBlock =
    doc.display.length === 0
      ? ''
      : `<h3>Monedas de presentación</h3><ul>${doc.display
          .map(
            (d) =>
              `<li><strong>${escapeHtml(d.currency)}</strong> · 1 ${escapeHtml(
                doc.portfolio.baseCurrency,
              )} = ${fmtNumber(d.fxRate)} ${escapeHtml(d.currency)} (${escapeHtml(d.fxDate)}): inicio ${fmtNumber(
                d.startValue,
              )}, cierre ${fmtNumber(d.endValue)}, variación ${fmtSignedNumber(d.absoluteChange)} (${fmtSignedPct(
                d.periodReturnPct,
              )})</li>`,
          )
          .join('')}</ul>`;

  const lookThroughBlock = (() => {
    const lt = doc.lookThrough;
    if (!lt?.enabled) return '';
    const head = `<tr><th>Subyacente</th><th class="num">Peso efectivo</th><th class="num">Directo</th><th class="num">Vía vehículos</th><th>Sector</th><th>País</th></tr>`;
    const body = lt.rows
      .map(
        (row) => `<tr>
        <td>${escapeHtml(row.name)}</td>
        <td class="num">${fmtPct(row.effectivePct)}</td>
        <td class="num">${fmtPct(row.directPct)}</td>
        <td class="num">${fmtPct(row.viaVehiclesPct)}</td>
        <td>${escapeHtml(row.sector ?? '—')}</td>
        <td>${escapeHtml(row.country ?? '—')}</td>
      </tr>`,
      )
      .join('');
    const groups = (title: string, rows: Array<{ key: string; weightPct: number }>): string =>
      rows.length === 0
        ? ''
        : `<h3>${escapeHtml(title)}</h3><table><thead><tr><th>Dimensión</th><th class="num">Peso</th></tr></thead><tbody>${rows
            .map((r) => `<tr><td>${escapeHtml(r.key)}</td><td class="num">${fmtPct(r.weightPct)}</td></tr>`)
            .join('')}</tbody></table>`;
    return `<h2>Subyacentes consolidados (look-through)</h2>
      <p class="meta">Composición conocida del ${fmtPct(lt.decompositionPct)} del valor del portafolio. Peso efectivo = posición directa + lo que se tiene a través de fondos y ETFs.</p>
      <table><thead>${head}</thead><tbody>${body}</tbody></table>
      ${groups('Exposición por sector (subyacentes)', lt.bySector)}
      ${groups('Exposición por país (subyacentes)', lt.byCountry)}`;
  })();

  const documentsBlock =
    doc.documents.length === 0
      ? ''
      : `<h2>Fichas técnicas consultadas</h2><table><thead><tr><th>Posición</th><th>Estado</th><th class="num">VL</th><th class="num">Composición</th><th>Documento</th></tr></thead><tbody>${doc.documents
          .map(
            (item) =>
              `<tr><td>${escapeHtml(item.instrumentId)}</td><td>${escapeHtml(item.status)}</td><td class="num">${
                item.nav ? fmtPrice(item.nav.value) : '—'
              }</td><td class="num">${item.compositionEntries}</td><td>${escapeHtml(item.url)}</td></tr>`,
          )
          .join('')}</tbody></table>`;

  const warnings =
    doc.warnings.length === 0
      ? ''
      : `<h2>Avisos del run</h2><div class="warn"><ul>${doc.warnings
          .map((w) => `<li>${escapeHtml(w)}</li>`)
          .join('')}</ul></div>`;

  const sources =
    doc.sources.map((s) => `${s.name} (${s.quotes} cotizaciones, ${s.errors} errores)`).join('; ') ||
    'sin datos de proveedores';

  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(doc.title)}</title>
<style>${STYLES}</style>
</head>
<body>
<div class="wrap">
  <h1>${escapeHtml(doc.title)}</h1>
  <p class="meta">${escapeHtml(doc.window.label)} (${doc.window.start} → ${doc.window.end}) · Corte ${escapeHtml(
    meta.weightsAsOf,
  )} · Moneda base ${escapeHtml(doc.portfolio.baseCurrency)} · Generado ${escapeHtml(doc.generatedAt)}</p>

  <h2>Resumen ejecutivo</h2>
  <ul>${highlights}</ul>
  <table><tbody>${summaryRows}</tbody></table>
  ${displayBlock}

  <h2>Movimientos de la semana</h2>
  <h3>Mayores aportes</h3>${moverTable(doc.movers.gainers)}
  <h3>Mayores lastres</h3>${moverTable(doc.movers.losers)}
  <h3>Todas las posiciones con precio</h3>${moverTable([...doc.movers.all].sort((a, b) => b.weightPct - a.weightPct))}

  <h2>Configuración del portafolio</h2>
  ${section('Por clase de activo', doc.breakdowns.byAssetClass)}
  ${section('Por sector', doc.breakdowns.bySector)}
  ${section('Por país', doc.breakdowns.byCountry)}
  ${section('Por moneda', doc.breakdowns.byCurrency)}

  ${lookThroughBlock}

  <h2>Concentración</h2>
  <ul>
    <li>Cinco mayores posiciones: ${fmtPct(doc.concentration.top5Pct)}</li>
    <li>HHI: ${fmtNumber(doc.concentration.hhi)}</li>
    <li>Posiciones: ${doc.concentration.positionsCount}</li>
  </ul>

  ${unresolved}
  ${documentsBlock}
  <h2>Metodología</h2>
  <ul>${Object.entries(doc.methodology)
    .map(([k, v]) => `<li><strong>${escapeHtml(k)}:</strong> ${escapeHtml(v)}</li>`)
    .join('')}<li><strong>fuentes:</strong> ${escapeHtml(sources)}</li></ul>
  ${warnings}
</div>
</body>
</html>
`;
}
