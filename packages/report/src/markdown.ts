import type { BreakdownRow, Mover, PeriodAnalysis } from '@nl/domain';
import {
  fmtNumber,
  fmtPct,
  fmtPrice,
  fmtSignedNumber,
  fmtSignedPct,
  fmtSignedPp,
  mdCell,
} from './format.js';
import type { NewsletterDocument, NewsletterMeta } from './json.js';

function moverTable(rows: Mover[]): string[] {
  if (rows.length === 0) return ['_Sin movimientos en este grupo._'];
  const lines = [
    '| Posición | Peso | Inicio | Fin | Retorno | Aporte | Fuente |',
    '|---|---:|---:|---:|---:|---:|---|',
  ];
  for (const row of rows) {
    lines.push(
      `| ${mdCell(row.name)} | ${fmtPct(row.weightPct)} | ${fmtPrice(row.startPrice)} | ${fmtPrice(row.endPrice)} | ${fmtSignedPct(row.periodReturnPct)} | ${fmtSignedPp(row.contributionPct)} | ${row.source}/${row.quality} |`,
    );
  }
  return lines;
}

function breakdownTable(rows: BreakdownRow[]): string[] {
  if (rows.length === 0) return ['_Sin datos._'];
  const lines = [
    '| Dimensión | Peso | Retorno del periodo | Aporte | Posiciones |',
    '|---|---:|---:|---:|---:|',
  ];
  for (const row of rows) {
    lines.push(
      `| ${mdCell(row.key)} | ${fmtPct(row.weightPct)} | ${fmtSignedPct(row.periodReturnPct)} | ${fmtSignedPp(row.contributionPct)} | ${row.positions} |`,
    );
  }
  return lines;
}

export function renderMarkdown(doc: NewsletterDocument, analysis: PeriodAnalysis, meta: NewsletterMeta): string {
  const t = analysis.totals;
  const lines: string[] = [];

  lines.push(`# ${doc.title}`);
  lines.push('');
  lines.push(
    `**Periodo:** ${doc.window.label} (${doc.window.start} → ${doc.window.end}) · **Corte:** ${meta.weightsAsOf} · **Moneda base:** ${doc.portfolio.baseCurrency}`,
  );
  lines.push('');
  lines.push('## Resumen ejecutivo');
  lines.push('');
  for (const highlight of doc.highlights) lines.push(`- ${highlight}`);
  lines.push('');
  lines.push('| Indicador | Valor |');
  lines.push('|---|---:|');
  lines.push(`| Valor al inicio del periodo | ${fmtNumber(t.startValue)} |`);
  lines.push(`| Valor al cierre del periodo | ${fmtNumber(t.endValue)} |`);
  lines.push(`| Variación absoluta | ${fmtSignedNumber(t.absoluteChange)} |`);
  lines.push(`| Rentabilidad del periodo | ${fmtSignedPct(t.periodReturnPct)} |`);
  lines.push(`| Cobertura de precios | ${fmtPct(t.coveragePct)} |`);
  lines.push(`| Posiciones con precio | ${t.positionsResolved} de ${t.positionsTotal} |`);
  lines.push('');

  if (doc.display.length > 0) {
    lines.push(`**Monedas de presentación** (tipo de cambio del cierre de la ventana):`);
    lines.push('');
    for (const d of doc.display) {
      lines.push(
        `- **${d.currency}** · 1 ${doc.portfolio.baseCurrency} = ${fmtNumber(d.fxRate)} ${d.currency} (${d.fxDate}): inicio ${fmtNumber(d.startValue)}, cierre ${fmtNumber(d.endValue)}, variación ${fmtSignedNumber(d.absoluteChange)} (${fmtSignedPct(d.periodReturnPct)}).`,
      );
    }
    lines.push('');
  }

  lines.push('## Movimientos de la semana');
  lines.push('');
  lines.push('### Mayores aportes');
  lines.push('');
  lines.push(...moverTable(doc.movers.gainers));
  lines.push('');
  lines.push('### Mayores lastres');
  lines.push('');
  lines.push(...moverTable(doc.movers.losers));
  lines.push('');
  lines.push('### Todas las posiciones con precio');
  lines.push('');
  lines.push(...moverTable([...doc.movers.all].sort((a, b) => b.weightPct - a.weightPct)));
  lines.push('');

  lines.push('## Configuración del portafolio');
  lines.push('');
  for (const [title, rows] of [
    ['Por clase de activo', doc.breakdowns.byAssetClass],
    ['Por sector', doc.breakdowns.bySector],
    ['Por país', doc.breakdowns.byCountry],
    ['Por moneda', doc.breakdowns.byCurrency],
  ] as const) {
    lines.push(`### ${title}`);
    lines.push('');
    lines.push(...breakdownTable(rows));
    lines.push('');
  }

  lines.push('### Concentración');
  lines.push('');
  lines.push(`- Cinco mayores posiciones: ${fmtPct(doc.concentration.top5Pct)} del portafolio.`);
  lines.push(`- Índice HHI: ${fmtNumber(doc.concentration.hhi)}.`);
  lines.push(`- Número de posiciones: ${doc.concentration.positionsCount}.`);
  lines.push('');
  lines.push('| Top posiciones | Peso |');
  lines.push('|---|---:|');
  for (const position of doc.topPositions) {
    lines.push(`| ${mdCell(position.name)} | ${fmtPct(position.weightPct)} |`);
  }
  lines.push('');

  if (doc.lookThrough?.enabled) {
    const lt = doc.lookThrough;
    lines.push('## Subyacentes consolidados (look-through)');
    lines.push('');
    lines.push(
      `Composición conocida del **${fmtPct(lt.decompositionPct)}** del valor del portafolio. Los pesos son efectivos: posición directa + lo que se tiene a través de fondos y ETFs.`,
    );
    lines.push('');
    lines.push('| Subyacente | Peso efectivo | Directo | Vía vehículos | Sector | País | Vehículos |');
    lines.push('|---|---:|---:|---:|---|---|---|');
    for (const row of lt.rows) {
      lines.push(
        `| ${mdCell(row.name)} | ${fmtPct(row.effectivePct)} | ${fmtPct(row.directPct)} | ${fmtPct(row.viaVehiclesPct)} | ${mdCell(row.sector ?? '—')} | ${mdCell(row.country ?? '—')} | ${mdCell(row.vehicles.join(', ') || '—')} |`,
      );
    }
    lines.push('');
    if (lt.bySector.length > 0) {
      lines.push('### Exposición por sector (subyacentes)');
      lines.push('');
      lines.push('| Sector | Peso |');
      lines.push('|---|---:|');
      for (const row of lt.bySector) lines.push(`| ${mdCell(row.key)} | ${fmtPct(row.weightPct)} |`);
      lines.push('');
    }
    if (lt.byCountry.length > 0) {
      lines.push('### Exposición por país (subyacentes)');
      lines.push('');
      lines.push('| País | Peso |');
      lines.push('|---|---:|');
      for (const row of lt.byCountry) lines.push(`| ${mdCell(row.key)} | ${fmtPct(row.weightPct)} |`);
      lines.push('');
    }
    if (lt.vehicles.length > 0) {
      lines.push('### Vehículos descompuestos');
      lines.push('');
      lines.push('| Vehículo | Peso | Líneas | Fuente | Fecha composición |');
      lines.push('|---|---:|---:|---|---|');
      for (const vehicle of lt.vehicles) {
        lines.push(
          `| ${mdCell(vehicle.name)} | ${fmtPct(vehicle.weightPct)} | ${vehicle.entries} | ${mdCell(vehicle.source)} | ${vehicle.asOf ?? '—'} |`,
        );
      }
      lines.push('');
    }
  }

  if (doc.unresolved.length > 0) {
    lines.push('## Posiciones sin precio');
    lines.push('');
    lines.push('| Posición | Peso | Motivo |');
    lines.push('|---|---:|---|');
    for (const item of doc.unresolved) {
      lines.push(`| ${mdCell(item.name)} | ${fmtPct(item.weightPct)} | ${mdCell(item.reason)} |`);
    }
    lines.push('');
  }

  if (doc.documents.length > 0) {
    lines.push('## Fichas técnicas consultadas');
    lines.push('');
    lines.push('| Posición | Estado | VL | Composición | Documento |');
    lines.push('|---|---|---:|---:|---|');
    for (const item of doc.documents) {
      lines.push(
        `| ${mdCell(item.instrumentId)} | ${item.status} | ${item.nav ? fmtPrice(item.nav.value) : '—'} | ${item.compositionEntries} líneas | ${mdCell(item.url)} |`,
      );
    }
    lines.push('');
  }

  lines.push('## Metodología y fuentes');
  lines.push('');
  for (const [key, text] of Object.entries(doc.methodology)) lines.push(`- **${key}:** ${text}`);
  lines.push(`- **fuentes:** ${doc.sources.map((s) => `${s.name} (${s.quotes} cotizaciones, ${s.errors} errores)`).join('; ') || 'sin datos de proveedores'}.`);
  lines.push(`- **generado:** ${doc.generatedAt} · esquema ${doc.schemaVersion}.`);
  lines.push('');

  if (doc.warnings.length > 0) {
    lines.push('## Avisos del run');
    lines.push('');
    for (const warning of doc.warnings) lines.push(`- ${warning}`);
    lines.push('');
  }

  return `${lines.join('\n').trimEnd()}\n`;
}
