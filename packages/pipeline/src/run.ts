import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { analyze, buildLookThrough, buildWindow } from '@nl/analysis';
import {
  isIsoDate,
  NewsletterError,
  RunManifestSchema,
  SCHEMA_VERSION,
  round,
  todayIn,
  type DisplayTotals,
  type DocumentRecord,
  type LookThrough,
  type NewsletterConfig,
  type RunManifest,
  type RunStatus,
  type VehicleComposition,
} from '@nl/domain';
import { CsvFileSource, GoogleSheetSource, XlsxFileSource, toSnapshot, type SheetSource } from '@nl/ingest';
import {
  FactsheetPriceProvider,
  FactsheetService,
  type DocumentsConfig,
} from '@nl/documents';
import {
  ChainQuoteProvider,
  FileCache,
  FixtureProvider,
  ManualCompositionProvider,
  ManualOverrideProvider,
  YahooCompositionProvider,
  YahooProvider,
  resolveFx,
  resolveQuotes,
  resolveSymbol,
  type QuoteProvider,
} from '@nl/marketdata';
import { buildNewsletterDocument, renderHtml, renderMarkdown, type NewsletterMeta } from '@nl/report';
import { loadConfig, readJsonSafe } from './config.js';

export interface RunOptions {
  configPath: string;
  source: 'fixtures' | 'csv' | 'xlsx' | 'gsheets';
  /** Ruta del CSV o Excel del portafolio (csv / xlsx / fixtures). */
  filePath?: string | undefined;
  /** Alias antiguo de `filePath`. */
  csvPath?: string | undefined;
  /** Nombre de la hoja dentro del libro Excel (por defecto, la primera). */
  sheetName?: string | undefined;
  spreadsheetId?: string | undefined;
  range?: string | undefined;
  asOf?: string | undefined;
  outDir?: string | undefined;
  /** Ignora la cache de precios. */
  refresh?: boolean | undefined;
  /** Para pruebas: sustituye el origen de datos. */
  sourceOverride?: SheetSource | undefined;
}

export interface RunResult {
  status: RunStatus;
  exitCode: number;
  outDir: string;
  manifest: RunManifest;
  /** Documento `newsletter.json` generado (ausente si el run falló). */
  document?: Record<string, unknown>;
}

async function buildSource(options: RunOptions): Promise<SheetSource> {
  if (options.sourceOverride) return options.sourceOverride;

  const filePath = options.filePath ?? options.csvPath;

  if (options.source === 'fixtures' || options.source === 'csv') {
    const path = filePath ?? (options.source === 'fixtures' ? 'fixtures/plantilla-cartera.csv' : '');
    if (path === '') {
      throw new NewsletterError('Falta --file con la ruta del CSV del portafolio', 'CONFIG');
    }
    return new CsvFileSource(path);
  }

  if (options.source === 'xlsx') {
    if (!filePath) {
      throw new NewsletterError('Falta --file con la ruta del Excel del portafolio', 'CONFIG');
    }
    return new XlsxFileSource(filePath, options.sheetName);
  }

  const spreadsheetId = options.spreadsheetId ?? process.env.NEWSLETTER_SHEET_ID ?? '';
  if (spreadsheetId === '') {
    throw new NewsletterError(
      'Falta el ID de la hoja: usa --sheet o la variable NEWSLETTER_SHEET_ID',
      'CONFIG',
    );
  }
  const range = options.range ?? process.env.NEWSLETTER_SHEET_RANGE ?? 'A1:Z1000';
  return new GoogleSheetSource({
    spreadsheetId,
    range,
    credentialsPath: process.env.GOOGLE_APPLICATION_CREDENTIALS ?? '',
    credentialsJson: process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? '',
  });
}

function buildProviders(
  cfg: NewsletterConfig,
  refresh: boolean | undefined,
  warnings: string[],
  factsheet: { service: FactsheetService | null; asOf: string },
): { providers: QuoteProvider[]; fxProvider: QuoteProvider } {
  const cache = new FileCache(cfg.providers.cacheDir, refresh ? 0 : cfg.providers.cacheTtlHours);
  const yahoo = new YahooProvider({
    timeoutMs: cfg.providers.timeoutMs,
    retries: cfg.providers.retries,
    cache,
  });

  const providers: QuoteProvider[] = [];
  for (const name of cfg.providers.order) {
    switch (name) {
      case 'overrides':
        providers.push(new ManualOverrideProvider(cfg.providers.overridesPath));
        break;
      case 'fixtures':
        providers.push(new FixtureProvider(cfg.providers.fixturesPath));
        break;
      case 'yahoo':
        providers.push(yahoo);
        break;
      case 'factsheet':
        if (factsheet.service) {
          providers.push(new FactsheetPriceProvider(factsheet.service, factsheet.asOf));
        } else {
          warnings.push('Proveedor "factsheet" ignorado: documents.enabled = false');
        }
        break;
      default:
        warnings.push(`Proveedor desconocido en la configuración: "${name}" (se ignora)`);
    }
  }
  return { providers, fxProvider: new ChainQuoteProvider(providers, 'fx-chain') };
}

/**
 * Un run completo: sheet -> snapshot -> precios -> análisis -> artefactos.
 * Nunca lanza por datos faltantes: degrada y lo declara en el manifest.
 */
export async function runNewsletter(options: RunOptions): Promise<RunResult> {
  const started = new Date();
  const runId = started.toISOString().replace(/[:.]/g, '-');
  const warnings: string[] = [];
  let outDir = options.outDir ?? 'runs';
  let minCoveragePct = 0;

  try {
    const cfg = await loadConfig(options.configPath);
    minCoveragePct = cfg.quality.minCoveragePct;

    const requested = options.asOf?.trim() ?? '';
    const asOf = requested === '' ? todayIn(cfg.period.timezone) : requested;
    if (!isIsoDate(asOf)) {
      throw new NewsletterError(`Fecha de corte inválida: "${requested}" (formato YYYY-MM-DD)`, 'CONFIG');
    }
    const window = buildWindow(asOf, cfg.period.days);
    outDir = options.outDir ?? join(cfg.output.dir, window.end);

    const source = await buildSource(options);
    const table = await source.read();
    const snapshot = toSnapshot(table, {
      asOf: window.end,
      baseCurrency: cfg.portfolio.baseCurrency,
      portfolioName: cfg.portfolio.name,
      columns: cfg.sheet.columns,
      source: { kind: options.source, ref: source.ref },
    });

    const symbolMap = await readJsonSafe<Record<string, string | null>>(
      cfg.providers.symbolMapPath,
      {},
      warnings,
    );

    const documentsConfig: DocumentsConfig = {
      ...cfg.documents,
      cacheTtlHours: options.refresh ? 0 : cfg.documents.cacheTtlHours,
    };
    const factsheetService = documentsConfig.enabled ? new FactsheetService(documentsConfig) : null;

    const { providers, fxProvider } = buildProviders(cfg, options.refresh, warnings, {
      service: factsheetService,
      asOf: window.end,
    });
    if (providers.length === 0) {
      throw new NewsletterError('No hay proveedores de precios configurados', 'CONFIG');
    }

    const resolved = await resolveQuotes(snapshot.holdings, {
      providers,
      symbolMap,
      baseCurrency: cfg.portfolio.baseCurrency,
      window: { start: window.start, end: window.end },
      fxProvider,
    });
    warnings.push(...resolved.warnings);

    const analysis = analyze(snapshot, resolved.quotes, {
      window,
      topMovers: cfg.quality.topMovers,
      baseCurrency: cfg.portfolio.baseCurrency,
    });

    // Monedas de presentación (p. ej. COP): cada extremo con el tipo de cambio de su fecha.
    const display: DisplayTotals[] = [];
    for (const currency of cfg.display.currencies) {
      if (currency === cfg.portfolio.baseCurrency) continue;
      const conversion = await resolveFx(fxProvider, cfg.portfolio.baseCurrency, currency, {
        start: window.start,
        end: window.end,
      });
      if (!conversion) {
        warnings.push(
          `Sin tipo de cambio ${cfg.portfolio.baseCurrency}/${currency}: no se publica en esa moneda`,
        );
        continue;
      }
      const startValue = analysis.totals.startValue * conversion.start;
      const endValue = analysis.totals.endValue * conversion.end;
      display.push({
        currency,
        fxRate: round(conversion.end, 4),
        fxDate: conversion.endDate,
        startValue: round(startValue, 2),
        endValue: round(endValue, 2),
        absoluteChange: round(endValue - startValue, 2),
        periodReturnPct: startValue > 0 ? round(((endValue - startValue) / startValue) * 100, 2) : 0,
      });
    }

    // Look-through: composición de cada fondo/ETF y consolidación de subyacentes.
    let lookThrough: LookThrough | null = null;
    if (cfg.lookThrough.enabled) {
      const manual = new ManualCompositionProvider(cfg.lookThrough.manualPath);
      const yahooComposition = cfg.lookThrough.useYahoo
        ? new YahooCompositionProvider({
            timeoutMs: cfg.providers.timeoutMs,
            cache: new FileCache(cfg.providers.cacheDir, options.refresh ? 0 : cfg.providers.cacheTtlHours),
          })
        : null;

      const compositions = new Map<string, VehicleComposition | null>();
      for (const holding of snapshot.holdings) {
        const kind = holding.instrument.kind;
        if (kind !== 'etf' && kind !== 'fund') continue;
        if (holding.weight * 100 < cfg.lookThrough.minVehicleWeightPct) continue;

        const symbol = resolveSymbol(holding.instrument, symbolMap) ?? holding.instrument.id;
        let composition = await manual.getComposition({ instrument: holding.instrument, symbol });
        if (!composition && factsheetService && holding.instrument.link) {
          const outcome = await factsheetService.inspect(holding.instrument, window.end);
          composition = outcome?.composition ?? null;
        }
        if (!composition && yahooComposition) {
          composition = await yahooComposition.getComposition({ instrument: holding.instrument, symbol });
        }
        compositions.set(holding.instrument.id, composition);
      }

      lookThrough = buildLookThrough(snapshot, compositions, {
        maxRows: cfg.lookThrough.maxRows,
        minVehicleWeightPct: cfg.lookThrough.minVehicleWeightPct,
      });
      warnings.push(...lookThrough.warnings);
    }

    const documents: DocumentRecord[] = factsheetService?.records() ?? [];
    for (const record of documents) {
      if (record.status === 'error') {
        warnings.push(`Documento ${record.instrumentId}: ${record.notes.join('; ')}`);
      }
    }

    const meta: NewsletterMeta = {
      title: cfg.output.title,
      generatedAt: new Date().toISOString(),
      portfolioName: cfg.portfolio.name,
      baseCurrency: cfg.portfolio.baseCurrency,
      weightsAsOf: window.end,
      source: { kind: options.source, ref: source.ref },
      // En el documento solo interesan las fuentes que aportaron o fallaron.
      sources: resolved.stats.filter((s) => s.quotes > 0 || s.errors > 0),
      display,
      lookThrough,
      documents,
    };

    const document = buildNewsletterDocument(analysis, meta);
    const markdown = renderMarkdown(document, analysis, meta);
    const html = renderHtml(document, analysis, meta);

    await mkdir(outDir, { recursive: true });
    await writeFile(join(outDir, 'newsletter.json'), `${JSON.stringify(document, null, 2)}\n`, 'utf8');
    await writeFile(join(outDir, 'newsletter.md'), markdown, 'utf8');
    await writeFile(join(outDir, 'newsletter.html'), html, 'utf8');

    const coverageOk = analysis.totals.coveragePct >= cfg.quality.minCoveragePct;
    const status: RunStatus = coverageOk && analysis.unresolved.length === 0 ? 'ok' : 'degraded';
    if (!coverageOk) {
      warnings.push(
        `Cobertura ${analysis.totals.coveragePct} % por debajo del mínimo ${cfg.quality.minCoveragePct} %`,
      );
    }

    const finished = new Date();
    const manifest: RunManifest = RunManifestSchema.parse({
      runId,
      status,
      exitCode: 0,
      schemaVersion: SCHEMA_VERSION,
      startedAt: started.toISOString(),
      finishedAt: finished.toISOString(),
      durationMs: finished.getTime() - started.getTime(),
      source: { kind: options.source, ref: source.ref },
      counts: {
        holdings: snapshot.holdings.length,
        resolved: analysis.totals.positionsResolved,
        unresolved: analysis.unresolved.length,
      },
      coveragePct: analysis.totals.coveragePct,
      minCoveragePct: cfg.quality.minCoveragePct,
      sources: resolved.stats,
      ...(lookThrough ? { lookThroughDecompositionPct: lookThrough.decompositionPct } : {}),
      warnings: [...analysis.warnings, ...warnings],
      artifacts: { json: 'newsletter.json', markdown: 'newsletter.md', html: 'newsletter.html' },
    });
    await writeFile(join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

    return {
      status,
      exitCode: 0,
      outDir,
      manifest,
      document: document as unknown as Record<string, unknown>,
    };
  } catch (error) {
    const finished = new Date();
    const message = error instanceof Error ? error.message : String(error);
    const code = error instanceof NewsletterError ? error.code : 'IO';
    warnings.push(`${code}: ${message}`);

    const manifest: RunManifest = RunManifestSchema.parse({
      runId,
      status: 'failed',
      exitCode: 1,
      schemaVersion: SCHEMA_VERSION,
      startedAt: started.toISOString(),
      finishedAt: finished.toISOString(),
      durationMs: finished.getTime() - started.getTime(),
      source: { kind: options.source, ref: options.csvPath ?? options.spreadsheetId ?? options.source },
      counts: { holdings: 0, resolved: 0, unresolved: 0 },
      coveragePct: 0,
      minCoveragePct,
      sources: [],
      warnings,
    });

    try {
      await mkdir(outDir, { recursive: true });
      await writeFile(join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    } catch {
      // si tampoco se puede escribir, el exit code sigue informando del fallo
    }

    return { status: 'failed', exitCode: 1, outDir, manifest };
  }
}
