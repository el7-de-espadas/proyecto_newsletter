import { readFile } from 'node:fs/promises';
import { NewsletterConfigSchema, NewsletterError, type NewsletterConfig } from '@nl/domain';

/** Lee y valida `config/newsletter.config.json`. Falla ruidosamente: la config no se adivina. */
export async function loadConfig(path: string): Promise<NewsletterConfig> {
  let raw: string;
  try {
    raw = await readFile(path, 'utf8');
  } catch {
    throw new NewsletterError(`No se encontró la configuración: ${path}`, 'CONFIG');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new NewsletterError(`Configuración con JSON inválido (${path}): ${(error as Error).message}`, 'CONFIG');
  }

  const result = NewsletterConfigSchema.safeParse(parsed);
  if (!result.success) {
    const detail = result.error.issues
      .map((issue) => `${issue.path.join('.') || '(raíz)'}: ${issue.message}`)
      .join('; ');
    throw new NewsletterError(`Configuración inválida (${path}): ${detail}`, 'CONFIG');
  }
  return result.data;
}

/** JSON opcional (symbol-map, overrides): si no existe o está roto, se avisa y se sigue. */
export async function readJsonSafe<T>(path: string, fallback: T, warnings: string[]): Promise<T> {
  try {
    const raw = await readFile(path, 'utf8');
    return JSON.parse(raw) as T;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT') {
      warnings.push(`No se pudo leer ${path}: ${(error as Error).message}`);
    }
    return fallback;
  }
}
