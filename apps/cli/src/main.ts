import { runNewsletter } from '@nl/pipeline';
import { parseArgs, USAGE } from './args.js';

/**
 * Punto de entrada. Imprime un resumen sin valores de cartera por defecto
 * (la cartera es sensible; el detalle queda en los artefactos).
 */
async function main(): Promise<void> {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`[newsletter] ${(error as Error).message}`);
    console.error(USAGE);
    process.exitCode = 2;
    return;
  }

  if (args.help) {
    console.log(USAGE);
    return;
  }

  const result = await runNewsletter({
    configPath: args.configPath,
    source: args.source,
    filePath: args.csvPath,
    sheetName: args.sheetName,
    spreadsheetId: args.spreadsheetId,
    range: args.range,
    asOf: args.asOf,
    outDir: args.outDir,
    refresh: args.refresh,
  });

  const { manifest } = result;
  console.log(`[newsletter] estado: ${manifest.status} (exit ${manifest.exitCode})`);
  console.log(`[newsletter] artefactos: ${result.outDir}`);
  console.log(
    `[newsletter] cobertura: ${manifest.coveragePct} % · posiciones: ${manifest.counts.resolved}/${manifest.counts.holdings}`,
  );
  if (manifest.warnings.length > 0) {
    console.log(`[newsletter] avisos: ${manifest.warnings.length}`);
    for (const warning of manifest.warnings.slice(0, 20)) console.log(`  - ${warning}`);
  }

  process.exitCode = result.exitCode;
}

void main();
