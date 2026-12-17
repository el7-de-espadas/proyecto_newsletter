import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

interface CacheEntry<T> {
  fetchedAt: string;
  payload: T;
}

/** Cache en disco por proveedor+símbolo, con TTL. TTL 0 = siempre refresca. */
export class FileCache {
  constructor(
    private readonly dir: string,
    private readonly ttlHours: number,
  ) {}

  private file(provider: string, key: string): string {
    const safe = `${provider}__${key.replace(/[^A-Za-z0-9._-]/g, '_')}.json`;
    return join(this.dir, safe);
  }

  async get<T>(provider: string, key: string): Promise<T | null> {
    if (this.ttlHours <= 0) return null;
    try {
      const raw = await readFile(this.file(provider, key), 'utf8');
      const entry = JSON.parse(raw) as CacheEntry<T>;
      const ageMs = Date.now() - new Date(entry.fetchedAt).getTime();
      if (ageMs > this.ttlHours * 3600_000) return null;
      return entry.payload;
    } catch {
      return null;
    }
  }

  async set<T>(provider: string, key: string, payload: T): Promise<void> {
    const file = this.file(provider, key);
    try {
      await mkdir(dirname(file), { recursive: true });
      const entry: CacheEntry<T> = { fetchedAt: new Date().toISOString(), payload };
      await writeFile(file, JSON.stringify(entry), 'utf8');
    } catch {
      // La cache es una optimización: si falla, el run continúa.
    }
  }
}
