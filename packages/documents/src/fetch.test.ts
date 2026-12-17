import { describe, expect, it } from 'vitest';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NewsletterError } from '@nl/domain';
import { DocumentFetcher } from './fetch.js';
import type { DocumentsConfig } from './types.js';

function config(overrides: Partial<DocumentsConfig> = {}): DocumentsConfig {
  return {
    enabled: true,
    cacheDir: join(tmpdir(), 'nl-docs-cache'),
    cacheTtlHours: 0,
    timeoutMs: 5000,
    retries: 0,
    maxBytes: 5_000_000,
    allowLocalFiles: false,
    navHistoryPath: join(tmpdir(), 'nl-nav.json'),
    navHistorySeedPaths: [],
    userAgent: 'test',
    ...overrides,
  };
}

describe('DocumentFetcher', () => {
  it('bloquea protocolos que no sean http/https', async () => {
    const fetcher = new DocumentFetcher(config({ allowLocalFiles: true }));
    await expect(fetcher.fetch('javascript:alert(1)')).rejects.toBeInstanceOf(NewsletterError);
    await expect(fetcher.fetch('ftp://ejemplo.com/ficha.pdf')).rejects.toBeInstanceOf(NewsletterError);
  });

  it('bloquea direcciones privadas para evitar SSRF', async () => {
    const fetcher = new DocumentFetcher(config());
    await expect(fetcher.fetch('http://localhost:8080/ficha.pdf')).rejects.toThrow(/privada|local/i);
    await expect(fetcher.fetch('http://192.168.1.10/ficha.pdf')).rejects.toThrow(/privada|local/i);
  });

  it('lee rutas locales solo si allowLocalFiles está activo', async () => {
    const strict = new DocumentFetcher(config({ allowLocalFiles: false }));
    await expect(strict.fetch('fixtures/fichas/fondo-renta-fija.html')).rejects.toBeInstanceOf(NewsletterError);

    const permissive = new DocumentFetcher(config({ allowLocalFiles: true }));
    const doc = await permissive.fetch('fixtures/fichas/fondo-renta-fija.html');
    expect(doc.contentType).toBe('text/html');
    expect(doc.bytes).toBeGreaterThan(100);
    expect(doc.sha256).toHaveLength(64);
  });

  it('cachea en disco cuando hay TTL', async () => {
    const cacheDir = await mkdtemp(join(tmpdir(), 'nl-docs-'));
    const fetcher = new DocumentFetcher(config({ allowLocalFiles: true, cacheDir, cacheTtlHours: 1 }));
    const first = await fetcher.fetch('fixtures/fichas/fondo-renta-fija.html');
    const second = await fetcher.fetch('fixtures/fichas/fondo-renta-fija.html');
    expect(first.sha256).toBe(second.sha256);
    expect(second.bytes).toBe(first.bytes);
  });

  it('error claro cuando el archivo local no existe', async () => {
    const fetcher = new DocumentFetcher(config({ allowLocalFiles: true }));
    await expect(fetcher.fetch('fixtures/fichas/no-existe.pdf')).rejects.toThrow(/No se pudo leer/);
  });
});
