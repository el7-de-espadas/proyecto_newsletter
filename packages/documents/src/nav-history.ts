import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { isIsoDate } from '@nl/domain';

export interface NavPoint {
  date: string;
  value: number;
  currency?: string;
}

type HistoryFile = Record<string, NavPoint[]>;

async function readSafe(path: string): Promise<HistoryFile> {
  try {
    const parsed: unknown = JSON.parse(await readFile(path, 'utf8'));
    return typeof parsed === 'object' && parsed !== null ? (parsed as HistoryFile) : {};
  } catch {
    return {};
  }
}

function mergePoints(a: NavPoint[], b: NavPoint[]): NavPoint[] {
  const byDate = new Map<string, NavPoint>();
  for (const point of [...a, ...b]) {
    if (!isIsoDate(point.date) || !Number.isFinite(point.value) || point.value <= 0) continue;
    byDate.set(point.date, point);
  }
  return [...byDate.values()].sort((x, y) => x.date.localeCompare(y.date));
}

/**
 * Historial local de VL por instrumento.
 *
 * Una ficha técnica es una foto de un día: para calcular el retorno del periodo hace falta
 * el VL de la semana anterior. Cada run añade su VL y así la segunda semana ya hay dos puntos.
 * Los archivos de `seedPaths` son de solo lectura (sirven para arrancar con un VL conocido).
 */
export class NavHistoryStore {
  private cache: HistoryFile | null = null;

  constructor(
    private readonly filePath: string,
    private readonly seedPaths: string[] = [],
  ) {}

  private async loadFromDisk(): Promise<HistoryFile> {
    const merged: HistoryFile = {};
    for (const seed of this.seedPaths) {
      const data = await readSafe(seed);
      for (const [id, points] of Object.entries(data)) {
        merged[id] = mergePoints(merged[id] ?? [], points);
      }
    }
    const own = await readSafe(this.filePath);
    for (const [id, points] of Object.entries(own)) {
      merged[id] = mergePoints(merged[id] ?? [], points);
    }
    return merged;
  }

  async load(): Promise<HistoryFile> {
    if (!this.cache) this.cache = await this.loadFromDisk();
    return this.cache;
  }

  async points(instrumentId: string): Promise<NavPoint[]> {
    const history = await this.load();
    return history[instrumentId] ?? [];
  }

  /** Añade un VL (dedupe por fecha) y persiste en `filePath`. */
  async record(instrumentId: string, point: NavPoint): Promise<void> {
    if (!isIsoDate(point.date) || !Number.isFinite(point.value) || point.value <= 0) return;
    const history = await this.load();
    history[instrumentId] = mergePoints(history[instrumentId] ?? [], [point]);
    try {
      await mkdir(dirname(this.filePath), { recursive: true });
      await writeFile(this.filePath, `${JSON.stringify(history, null, 2)}\n`, 'utf8');
    } catch {
      // Si no se puede persistir, el run sigue con el punto en memoria.
    }
  }
}
