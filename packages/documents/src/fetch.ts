import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { NewsletterError } from '@nl/domain';
import type { DocumentsConfig, FetchedDocument } from './types.js';

interface CacheMeta {
  url: string;
  finalUrl: string;
  contentType: string;
  bytes: number;
  sha256: string;
  fetchedAt: string;
}

const PRIVATE_HOST = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|::1$|\[::1\])/i;

export function hasLocalProtocol(url: string): boolean {
  return /^file:\/\//i.test(url);
}

export function assertFetchableUrl(url: string, allowLocalFiles: boolean): URL {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new NewsletterError(`Link inválido (no es una URL): ${url}`, 'MARKET_DATA');
  }
  if (parsed.protocol === 'file:') {
    if (!allowLocalFiles) {
      throw new NewsletterError(`Link local no permitido (documents.allowLocalFiles=false): ${url}`, 'CONFIG');
    }
    return parsed;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new NewsletterError(`Protocolo no soportado en link: ${parsed.protocol}`, 'CONFIG');
  }
  if (!allowLocalFiles && PRIVATE_HOST.test(parsed.hostname)) {
    throw new NewsletterError(`Link a dirección privada bloqueado por seguridad: ${parsed.hostname}`, 'CONFIG');
  }
  return parsed;
}

function guessContentType(url: string): string {
  const clean = url.split('?')[0]?.toLowerCase() ?? '';
  if (clean.endsWith('.pdf')) return 'application/pdf';
  if (clean.endsWith('.xlsx') || clean.endsWith('.xlsm')) {
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  }
  if (clean.endsWith('.csv')) return 'text/csv';
  if (clean.endsWith('.html') || clean.endsWith('.htm')) return 'text/html';
  if (clean.endsWith('.txt')) return 'text/plain';
  return 'application/octet-stream';
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Descarga (y cachea en disco) la ficha técnica enlazada en el sheet.
 * - Solo http/https (o `file://` con allowLocalFiles para demo/tests).
 * - Bloquea direcciones privadas para evitar SSRF desde un link manipulado.
 * - Limita tamaño, tiempo y reintentos.
 */
export class DocumentFetcher {
  constructor(private readonly config: DocumentsConfig) {}

  private cachePath(url: string): string {
    const key = createHash('sha1').update(url).digest('hex');
    return join(this.config.cacheDir, key);
  }

  private async readCache(url: string): Promise<FetchedDocument | null> {
    if (this.config.cacheTtlHours <= 0) return null;
    try {
      const base = this.cachePath(url);
      const meta = JSON.parse(await readFile(`${base}.meta.json`, 'utf8')) as CacheMeta;
      const ageMs = Date.now() - new Date(meta.fetchedAt).getTime();
      if (ageMs > this.config.cacheTtlHours * 3600_000) return null;
      const body = new Uint8Array(await readFile(`${base}.bin`));
      return { ...meta, cacheHit: true, body };
    } catch {
      return null;
    }
  }

  private async writeCache(doc: FetchedDocument): Promise<void> {
    try {
      const base = this.cachePath(doc.url);
      await mkdir(this.config.cacheDir, { recursive: true });
      const meta: CacheMeta = {
        url: doc.url,
        finalUrl: doc.finalUrl,
        contentType: doc.contentType,
        bytes: doc.bytes,
        sha256: doc.sha256,
        fetchedAt: doc.fetchedAt,
      };
      await writeFile(`${base}.meta.json`, JSON.stringify(meta, null, 2), 'utf8');
      await writeFile(`${base}.bin`, doc.body);
    } catch {
      // La cache es una optimización: si falla, el run continúa.
    }
  }

  private async fetchLocal(parsed: URL): Promise<FetchedDocument> {
    const path = decodeURIComponent(parsed.pathname.replace(/^\/([A-Za-z]:)/, '$1'));
    let buffer: Buffer;
    try {
      buffer = await readFile(path);
    } catch (error) {
      throw new NewsletterError(`No se pudo leer el archivo local ${path}: ${(error as Error).message}`, 'MARKET_DATA');
    }
    if (buffer.byteLength > this.config.maxBytes) {
      throw new NewsletterError(`Archivo local mayor que maxBytes (${buffer.byteLength})`, 'MARKET_DATA');
    }
    const body = new Uint8Array(buffer);
    return {
      url: parsed.href,
      finalUrl: parsed.href,
      contentType: guessContentType(parsed.href),
      bytes: body.byteLength,
      sha256: createHash('sha256').update(body).digest('hex'),
      fetchedAt: new Date().toISOString(),
      cacheHit: false,
      body,
    };
  }

  private async fetchHttp(parsed: URL): Promise<FetchedDocument> {
    let lastError: unknown = null;
    for (let attempt = 0; attempt <= this.config.retries; attempt += 1) {
      try {
        const response = await fetch(parsed.href, {
          headers: { 'User-Agent': this.config.userAgent, Accept: '*/*' },
          redirect: 'follow',
          signal: AbortSignal.timeout(this.config.timeoutMs),
        });
        if (!response.ok) {
          throw new NewsletterError(`HTTP ${response.status} al descargar ${parsed.href}`, 'MARKET_DATA');
        }
        const declared = Number(response.headers.get('content-length') ?? '0');
        if (declared > this.config.maxBytes) {
          throw new NewsletterError(
            `El archivo declara ${declared} bytes, más que maxBytes (${this.config.maxBytes})`,
            'MARKET_DATA',
          );
        }
        const buffer = new Uint8Array(await response.arrayBuffer());
        if (buffer.byteLength > this.config.maxBytes) {
          throw new NewsletterError(
            `El archivo descargado (${buffer.byteLength} bytes) supera maxBytes (${this.config.maxBytes})`,
            'MARKET_DATA',
          );
        }
        const headerType = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';
        const contentType = headerType !== '' && headerType !== 'application/octet-stream'
          ? headerType
          : guessContentType(parsed.href);
        return {
          url: parsed.href,
          finalUrl: response.url || parsed.href,
          contentType,
          bytes: buffer.byteLength,
          sha256: createHash('sha256').update(buffer).digest('hex'),
          fetchedAt: new Date().toISOString(),
          cacheHit: false,
          body: buffer,
        };
      } catch (error) {
        lastError = error;
        if (attempt < this.config.retries) await sleep(300 * 2 ** attempt);
      }
    }
    const reason = lastError instanceof Error ? lastError.message : String(lastError);
    throw lastError instanceof NewsletterError
      ? lastError
      : new NewsletterError(`No se pudo descargar ${parsed.href}: ${reason}`, 'MARKET_DATA');
  }

  private async fetchRelativePath(path: string): Promise<FetchedDocument> {
    if (!this.config.allowLocalFiles) {
      throw new NewsletterError(`Link local no permitido (documents.allowLocalFiles=false): ${path}`, 'CONFIG');
    }
    const absolute = resolve(path);
    const asUrl = pathToFileURL(absolute);
    return this.fetchLocal(asUrl);
  }

  async fetch(url: string): Promise<FetchedDocument> {
    if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) return this.fetchRelativePath(url);

    const parsed = assertFetchableUrl(url, this.config.allowLocalFiles);
    if (parsed.protocol === 'file:') return this.fetchLocal(parsed);

    const cached = await this.readCache(url);
    if (cached) return cached;

    const doc = await this.fetchHttp(parsed);
    await this.writeCache(doc);
    return doc;
  }
}
