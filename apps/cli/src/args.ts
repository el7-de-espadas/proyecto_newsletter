export interface CliArgs {
  configPath: string;
  source: 'fixtures' | 'csv' | 'xlsx' | 'gsheets';
  csvPath?: string;
  sheetName?: string;
  spreadsheetId?: string;
  range?: string;
  asOf?: string;
  outDir?: string;
  refresh: boolean;
  help: boolean;
}

export const USAGE = `Uso: pnpm newsletter -- [opciones]

  --source <fixtures|csv|xlsx|gsheets>  Origen del portafolio (por defecto: fixtures)
  --file <ruta>                    CSV o Excel del portafolio (--source csv | xlsx)
  --sheet-name <nombre>            Pestaña del Excel (por defecto: la primera)
  --sheet <id>                     ID de la hoja de Google (--source gsheets)
  --range <A1>                     Rango de la hoja (por defecto: A1:Z1000)
  --as-of <YYYY-MM-DD>             Fecha de corte (por defecto: hoy en la zona configurada)
  --out <dir>                      Carpeta de salida (por defecto: runs/<fecha>)
  --config <ruta>                  Configuración (por defecto: config/newsletter.config.json)
  --refresh                        Ignora la cache de precios
  --help                           Muestra esta ayuda
`;

const SOURCES = ['fixtures', 'csv', 'xlsx', 'gsheets'] as const;

/** Parseo mínimo de argumentos: sin dependencias, con validación explícita. */
export function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    configPath: 'config/newsletter.config.json',
    source: 'fixtures',
    refresh: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    // `pnpm run <script> -- ...` puede colar el separador como argumento.
    if (arg === '--') continue;
    const next = argv[i + 1];
    const takeValue = (): string => {
      if (next === undefined || next.startsWith('--')) {
        throw new Error(`Falta el valor de ${arg}`);
      }
      i += 1;
      return next;
    };

    switch (arg) {
      case '--source': {
        const value = takeValue();
        if (!SOURCES.includes(value as (typeof SOURCES)[number])) {
          throw new Error(`Origen inválido "${value}". Usa: ${SOURCES.join(', ')}`);
        }
        args.source = value as CliArgs['source'];
        break;
      }
      case '--file':
        args.csvPath = takeValue();
        break;
      case '--sheet-name':
        args.sheetName = takeValue();
        break;
      case '--sheet':
        args.spreadsheetId = takeValue();
        break;
      case '--range':
        args.range = takeValue();
        break;
      case '--as-of':
        args.asOf = takeValue();
        break;
      case '--out':
        args.outDir = takeValue();
        break;
      case '--config':
        args.configPath = takeValue();
        break;
      case '--refresh':
        args.refresh = true;
        break;
      case '--help':
      case '-h':
        args.help = true;
        break;
      default:
        throw new Error(`Argumento no reconocido: ${arg}`);
    }
  }

  return args;
}
