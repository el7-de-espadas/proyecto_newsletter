import type { CompositionEntry, VehicleComposition } from '@nl/domain';
import { normalizeComposition, type CompositionProvider, type CompositionQuery } from './composition.js';
import type { FileCache } from './cache.js';

interface YahooTopHoldings {
  quoteSummary?: {
    result?: Array<{
      topHoldings?: {
        holdings?: Array<{ symbol?: string; holdingName?: string; holdingPercent?: { raw?: number } }>;
        equityHoldings?: { holdings?: Array<{ symbol?: string; holdingName?: string; holdingPercent?: { raw?: number } }> };
        bondHoldings?: { holdings?: Array<{ symbol?: string; holdingName?: string; holdingPercent?: { raw?: number } }> };
      };
    }>;
    error?: { code?: string; description?: string };
  };
}

const UA = 'Mozilla/5.0 (compatible; newsletter-financiero/0.1)';

/**
 * Composición de ETFs desde el módulo `topHoldings` de Yahoo.
 *
 * No es un endpoint documentado y exige cookie + crumb (mismo mecanismo que la web).
 * Por eso: (1) es opcional en la configuración, (2) se cachea en disco y (3) si falla
 * el pipeline sigue con la composición manual o marca el vehículo como no descompuesto.
 */
export class YahooCompositionProvider implements CompositionProvider {
  readonly name = 'yahoo';
  private session: { cookie: string; crumb: string } | null = null;

  constructor(
    private readonly options: { timeoutMs: number; cache?: FileCache | undefined },
  ) {}

  private async newSession(): Promise<{ cookie: string; crumb: string } | null> {
    try {
      const landing = await fetch('https://fc.yahoo.com', {
        headers: { 'User-Agent': UA },
        redirect: 'manual',
        signal: AbortSignal.timeout(this.options.timeoutMs),
      });
      const cookies = landing.headers.getSetCookie?.() ?? [];
      const cookie = cookies
        .map((c) => c.split(';')[0])
        .filter((c): c is string => typeof c === 'string' && c !== '')
        .join('; ');

      const crumbResponse = await fetch('https://query1.finance.yahoo.com/v1/test/getcrumb', {
        headers: { 'User-Agent': UA, Accept: 'text/plain', ...(cookie ? { cookie } : {}) },
        signal: AbortSignal.timeout(this.options.timeoutMs),
      });
      const crumb = (await crumbResponse.text()).trim();
      if (!crumb || crumb.length > 32 || crumb.includes('<')) return null;
      this.session = { cookie, crumb };
      return this.session;
    } catch {
      return null;
    }
  }

  private async fetchTopHoldings(symbol: string): Promise<YahooTopHoldings | null> {
    const session = this.session ?? (await this.newSession());
    if (!session) return null;

    const url =
      'https://query2.finance.yahoo.com/v10/finance/quoteSummary/' +
      `${encodeURIComponent(symbol)}?modules=topHoldings&crumb=${encodeURIComponent(session.crumb)}`;

    const response = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'application/json', ...(session.cookie ? { cookie: session.cookie } : {}) },
      signal: AbortSignal.timeout(this.options.timeoutMs),
    });
    if (!response.ok) return null;
    const json = (await response.json()) as YahooTopHoldings;
    if (json.quoteSummary?.error) {
      // El crumb caduca: se descarta y se reintenta en la siguiente llamada.
      this.session = null;
      return null;
    }
    return json;
  }

  async getComposition(query: CompositionQuery): Promise<VehicleComposition | null> {
    const cacheKey = `topHoldings_${query.symbol}`;
    const cached = await this.options.cache?.get<VehicleComposition>(this.name, cacheKey);
    if (cached && cached.entries.length > 0) return cached;

    const json = await this.fetchTopHoldings(query.symbol);
    const top = json?.quoteSummary?.result?.[0]?.topHoldings;
    if (!top) return null;

    const raw = top.holdings ?? [
      ...(top.equityHoldings?.holdings ?? []),
      ...(top.bondHoldings?.holdings ?? []),
    ];

    const entries: CompositionEntry[] = raw
      .map((h) => {
        const percent = h.holdingPercent?.raw;
        const name = h.holdingName ?? h.symbol ?? '';
        if (typeof percent !== 'number' || !Number.isFinite(percent) || percent <= 0 || name === '') {
          return null;
        }
        return {
          name,
          weight: percent * 100,
          ...(h.symbol ? { symbol: h.symbol } : {}),
        } satisfies CompositionEntry;
      })
      .filter((entry): entry is CompositionEntry => entry !== null);

    if (entries.length === 0) return null;

    const composition = normalizeComposition(query.symbol, entries, {
      source: 'yahoo topHoldings',
      notes: ['Composición publicada por Yahoo: solo las mayores posiciones'],
    });
    await this.options.cache?.set(this.name, cacheKey, composition);
    return composition;
  }
}
