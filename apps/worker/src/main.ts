import { runNewsletter } from '@nl/pipeline';

/**
 * Entrada del cron. Todo por entorno, sin argumentos:
 *   NEWSLETTER_SOURCE=gsheets NEWSLETTER_SHEET_ID=... NEWSLETTER_SHEET_RANGE=Cartera!A1:J200
 *   GOOGLE_SERVICE_ACCOUNT_JSON=... (o GOOGLE_APPLICATION_CREDENTIALS con ruta al JSON)
 */
async function main(): Promise<void> {
  const source = (process.env.NEWSLETTER_SOURCE ?? 'fixtures') as 'fixtures' | 'csv' | 'xlsx' | 'gsheets';
  const result = await runNewsletter({
    configPath: process.env.NEWSLETTER_CONFIG ?? 'config/newsletter.config.json',
    source,
    filePath: process.env.NEWSLETTER_FILE_PATH ?? process.env.NEWSLETTER_CSV_PATH,
    sheetName: process.env.NEWSLETTER_SHEET_NAME,
    spreadsheetId: process.env.NEWSLETTER_SHEET_ID,
    range: process.env.NEWSLETTER_SHEET_RANGE,
    asOf: process.env.NEWSLETTER_AS_OF,
    outDir: process.env.NEWSLETTER_OUT_DIR,
  });

  console.log(
    `[worker] ${result.status} · cobertura ${result.manifest.coveragePct} % · ${result.outDir} · exit ${result.exitCode}`,
  );
  for (const warning of result.manifest.warnings) console.log(`[worker] aviso: ${warning}`);

  process.exitCode = result.exitCode;
}

void main();
