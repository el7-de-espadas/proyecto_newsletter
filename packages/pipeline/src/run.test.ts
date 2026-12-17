import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runNewsletter } from './run.js';

describe('runNewsletter (modo fixtures, end to end)', () => {
  it('genera los cuatro artefactos, con COP y look-through', async () => {
    const outDir = await mkdtemp(join(tmpdir(), 'newsletter-'));
    const result = await runNewsletter({
      configPath: 'config/newsletter.config.json',
      source: 'fixtures',
      asOf: '2026-12-10',
      outDir,
    });

    expect(result.exitCode).toBe(0);
    expect(result.status).toBe('ok');
    expect(result.manifest.coveragePct).toBe(100);
    expect(result.manifest.counts).toEqual({ holdings: 6, resolved: 6, unresolved: 0 });

    const json = JSON.parse(await readFile(join(outDir, 'newsletter.json'), 'utf8')) as {
      schemaVersion: string;
      totals: { periodReturnPct: number; startValue: number; endValue: number };
      display: Array<{ currency: string; fxRate: number; endValue: number }>;
      lookThrough: { enabled: boolean; decompositionPct: number; rows: Array<{ name: string; effectivePct: number }> };
      movers: { all: Array<{ instrumentId: string; source: string; quality: string }> };
      documents: Array<{
        instrumentId: string;
        url: string;
        status: string;
        nav?: { value: number; date?: string };
        compositionEntries: number;
      }>;
      methodology: Record<string, string>;
    };

    expect(json.schemaVersion).toBe('1.0.0');
    expect(json.totals.startValue).toBe(206515.08);
    expect(json.totals.endValue).toBe(203231.52);
    expect(json.totals.periodReturnPct).toBe(-1.59);
    expect(json.movers.all).toHaveLength(6);

    // Moneda de presentación: USD -> COP con la TRM del cierre de la ventana.
    expect(json.display).toHaveLength(1);
    expect(json.display[0]?.currency).toBe('COP');
    expect(json.display[0]?.fxRate).toBe(3490.32);

    // Look-through: ETF (23,5 %) + fondo (10,7 %) descompuestos y Apple consolidada.
    expect(json.lookThrough.enabled).toBe(true);
    expect(json.lookThrough.decompositionPct).toBe(34.11);
    const apple = json.lookThrough.rows.find((row) => row.name === 'Apple Inc.');
    expect(apple?.effectivePct).toBe(26.18);

    // La ficha técnica enlazada en el sheet resolvió el fondo (VL + composición).
    expect(json.documents).toHaveLength(1);
    const ficha = json.documents[0];
    expect(ficha?.instrumentId).toBe('ES0113900J37');
    expect(ficha?.status).toBe('parsed');
    expect(ficha?.url).toContain('fondo-renta-fija.html');
    expect(ficha?.nav?.value).toBe(15.42);
    expect(ficha?.compositionEntries).toBe(4);

    const fund = json.movers.all.find((m) => m.instrumentId === 'ES0113900J37');
    expect(fund?.source).toBe('factsheet');
    expect(fund?.quality).toBe('medium');

    const markdown = await readFile(join(outDir, 'newsletter.md'), 'utf8');
    expect(markdown).toContain('# Newsletter semanal de portafolio');
    expect(markdown).toContain('## Subyacentes consolidados (look-through)');
    expect(markdown).toContain('**COP**');
    expect(markdown).toContain('## Configuración del portafolio');
    expect(markdown).toContain('## Fichas técnicas consultadas');

    const html = await readFile(join(outDir, 'newsletter.html'), 'utf8');
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('look-through');

    const manifest = JSON.parse(await readFile(join(outDir, 'manifest.json'), 'utf8')) as {
      status: string;
      lookThroughDecompositionPct: number;
      artifacts: Record<string, string>;
    };
    expect(manifest.status).toBe('ok');
    expect(manifest.lookThroughDecompositionPct).toBe(34.11);
    expect(manifest.artifacts.json).toBe('newsletter.json');
  });

  it('degrada cuando la cobertura baja del umbral, sin lanzar', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'newsletter-degraded-'));
    const configPath = join(dir, 'config.json');
    await writeFile(
      configPath,
      JSON.stringify({
        portfolio: { name: 'Test', baseCurrency: 'USD' },
        period: { days: 7, timezone: 'America/Bogota' },
        sheet: {
          columns: {
            name: 'nombre',
            symbol: 'ticker',
            isin: 'isin',
            kind: 'tipo',
            quantity: 'cantidad',
            value: 'valor_mercado',
            currency: 'moneda',
            sector: 'sector',
            country: 'pais',
            assetClass: 'clase_activo',
          },
        },
        providers: {
          // sin overrides: el fondo por ISIN y el bono se quedan sin precio
          order: ['fixtures'],
          fixturesPath: 'fixtures/precios-ejemplo.json',
          overridesPath: join(dir, 'no-existe.json'),
          symbolMapPath: 'config/symbol-map.json',
          cacheDir: join(dir, 'cache'),
          cacheTtlHours: 0,
          retries: 0,
          timeoutMs: 1000,
        },
        quality: { minCoveragePct: 90, topMovers: 5 },
        output: { dir, title: 'Test' },
      }),
      'utf8',
    );

    const result = await runNewsletter({
      configPath,
      source: 'csv',
      csvPath: 'fixtures/plantilla-cartera.csv',
      asOf: '2026-12-10',
      outDir: join(dir, 'out'),
    });

    expect(result.exitCode).toBe(0);
    expect(result.status).toBe('degraded');
    expect(result.manifest.counts.unresolved).toBe(2);
    expect(result.manifest.coveragePct).toBeLessThan(90);
    expect(result.manifest.warnings.join(' ')).toContain('por debajo del mínimo');
  });

  it('falla con exit 1 y manifest útil si no encuentra la configuración', async () => {
    const outDir = await mkdtemp(join(tmpdir(), 'newsletter-fail-'));
    const result = await runNewsletter({
      configPath: 'config/no-existe.json',
      source: 'fixtures',
      asOf: '2026-12-10',
      outDir,
    });
    expect(result.status).toBe('failed');
    expect(result.exitCode).toBe(1);
    expect(result.manifest.warnings.join(' ')).toContain('CONFIG');
  });
});
