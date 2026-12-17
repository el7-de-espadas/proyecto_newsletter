import { addDays, todayIn } from '@nl/domain';
import { YahooProvider } from '@nl/marketdata';

/**
 * Diagnóstico de fuentes de precios.
 *   pnpm check:sources -- AAPL IWDA.AS ES0113900J37
 * Sirve para saber, antes de tocar el sheet, qué símbolos resuelven y cuáles no.
 */
async function main(): Promise<void> {
  const symbols = process.argv.slice(2).filter((arg) => !arg.startsWith('-'));
  if (symbols.length === 0) {
    console.error('Uso: pnpm check:sources -- <SÍMBOLO...>');
    process.exitCode = 2;
    return;
  }

  const end = todayIn('America/Bogota');
  const start = addDays(end, -10);
  console.log(`Ventana de prueba: ${start} -> ${end}`);

  const yahoo = new YahooProvider({ timeoutMs: 20_000, retries: 1 });

  for (const symbol of symbols) {
    try {
      const series = await yahoo.getSeries({
        instrument: { id: symbol, name: symbol, kind: 'etf', currency: 'USD' },
        symbol,
        window: { start, end },
      });
      if (!series || series.points.length === 0) {
        console.log(`${symbol}: sin datos`);
        continue;
      }
      const first = series.points[0];
      const last = series.points[series.points.length - 1];
      console.log(
        `${symbol}: ${series.points.length} puntos · ${first?.date} (${first?.close}) -> ${last?.date} (${last?.close}) · ${series.currency ?? 'moneda desconocida'} · ${series.quality}`,
      );
    } catch (error) {
      console.log(`${symbol}: ERROR ${(error as Error).message}`);
    }
  }
}

void main();
