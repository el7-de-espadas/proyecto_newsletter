import { describe, expect, it } from 'vitest';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NavHistoryStore } from './nav-history.js';

describe('NavHistoryStore', () => {
  it('mezcla semillas con el historial propio y deduplica por fecha', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'nl-nav-'));
    const seedPath = join(dir, 'seed.json');
    await writeFile(
      seedPath,
      JSON.stringify({ F: [{ date: '2026-12-03', value: 15.31 }, { date: '2026-12-03', value: 99 }] }),
      'utf8',
    );

    const store = new NavHistoryStore(join(dir, 'history.json'), [seedPath]);
    expect((await store.points('F')).length).toBe(1);
    expect((await store.points('F'))[0]?.value).toBe(99);

    await store.record('F', { date: '2026-12-10', value: 15.42, currency: 'EUR' });
    const points = await store.points('F');
    expect(points.map((p) => p.date)).toEqual(['2026-12-03', '2026-12-10']);
    expect(points[1]?.value).toBe(15.42);
  });

  it('ignora puntos inválidos', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'nl-nav-'));
    const store = new NavHistoryStore(join(dir, 'history.json'));
    await store.record('F', { date: 'no-es-fecha', value: 10 });
    await store.record('F', { date: '2026-12-10', value: 0 });
    expect(await store.points('F')).toEqual([]);
  });

  it('persiste y relee desde disco en una instancia nueva', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'nl-nav-'));
    const path = join(dir, 'history.json');
    const store = new NavHistoryStore(path);
    await store.record('X', { date: '2026-12-10', value: 100 });

    const reloaded = new NavHistoryStore(path);
    expect((await reloaded.points('X'))[0]?.value).toBe(100);
  });
});
