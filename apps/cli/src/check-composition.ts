import { YahooCompositionProvider } from '@nl/marketdata';
import { FileCache } from '@nl/marketdata';

/**
 * Diagnóstico de composición (look-through) de un vehículo.
 *   pnpm check:composition -- IWDA.AS
 * Sirve para saber si Yahoo publica la cartera y con qué cobertura.
 */
async function main(): Promise<void> {
  const symbol = process.argv.slice(2).find((arg) => !arg.startsWith('-'));
  if (!symbol) {
    console.error('Uso: pnpm check:composition -- <SÍMBOLO>');
    process.exitCode = 2;
    return;
  }

  const provider = new YahooCompositionProvider({
    timeoutMs: 20_000,
    cache: new FileCache('runs/.cache', 0),
  });

  const composition = await provider.getComposition({
    instrument: { id: symbol, name: symbol, kind: 'etf', currency: 'USD' },
    symbol,
  });

  if (!composition) {
    console.log(`${symbol}: sin composición disponible (Yahoo no la publica o rechazó la petición)`);
    return;
  }

  const sum = composition.entries.reduce((acc, e) => acc + e.weight, 0);
  console.log(
    `${symbol}: ${composition.entries.length} líneas · ${composition.source} · suma ${sum.toFixed(2)} %`,
  );
  for (const note of composition.notes) console.log(`  nota: ${note}`);
  for (const entry of composition.entries.slice(0, 12)) {
    console.log(`  ${entry.weight.toFixed(2).padStart(6)} %  ${entry.name}${entry.symbol ? ` (${entry.symbol})` : ''}`);
  }
}

void main();
