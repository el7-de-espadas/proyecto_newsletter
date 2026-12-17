import { google } from 'googleapis';
import { readFile } from 'node:fs/promises';
import { NewsletterError } from '@nl/domain';
import type { SheetSource, SheetTable } from './types.js';

export interface GoogleSheetOptions {
  spreadsheetId: string;
  /** Rango A1, p. ej. `Cartera!A1:J200`. */
  range: string;
  /** Ruta al JSON de la cuenta de servicio (local). */
  credentialsPath?: string;
  /** JSON de la cuenta de servicio en texto (CI). */
  credentialsJson?: string;
}

const SCOPES = ['https://www.googleapis.com/auth/spreadsheets.readonly'];

/**
 * Lectura de solo lectura del portafolio.
 * Requiere una cuenta de servicio con acceso de lector a la hoja.
 * Docs: https://developers.google.com/workspace/sheets/api/guides/authorizing
 */
export class GoogleSheetSource implements SheetSource {
  readonly name = 'gsheets' as const;
  readonly ref: string;

  constructor(private readonly options: GoogleSheetOptions) {
    this.ref = `sheet:${options.spreadsheetId}/${options.range}`;
  }

  private async buildAuth(): Promise<InstanceType<typeof google.auth.GoogleAuth>> {
    const scopes = SCOPES;
    if (this.options.credentialsJson && this.options.credentialsJson.trim() !== '') {
      let credentials: unknown;
      try {
        credentials = JSON.parse(this.options.credentialsJson);
      } catch {
        throw new NewsletterError('GOOGLE_SERVICE_ACCOUNT_JSON no es JSON válido', 'CONFIG');
      }
      return new google.auth.GoogleAuth({
        scopes,
        credentials: credentials as Record<string, unknown>,
      });
    }
    const keyFile = this.options.credentialsPath;
    if (!keyFile) {
      throw new NewsletterError(
        'Faltan credenciales: define GOOGLE_APPLICATION_CREDENTIALS o GOOGLE_SERVICE_ACCOUNT_JSON',
        'CONFIG',
      );
    }
    try {
      await readFile(keyFile, 'utf8');
    } catch {
      throw new NewsletterError(`No se pudo leer el archivo de credenciales: ${keyFile}`, 'CONFIG');
    }
    return new google.auth.GoogleAuth({ scopes, keyFile });
  }

  async read(): Promise<SheetTable> {
    const auth = await this.buildAuth();
    const client = google.sheets({ version: 'v4', auth });

    try {
      const response = await client.spreadsheets.values.get({
        spreadsheetId: this.options.spreadsheetId,
        range: this.options.range,
        valueRenderOption: 'UNFORMATTED_VALUE',
        dateTimeRenderOption: 'FORMATTED_STRING',
      });
      const values = response.data.values ?? [];
      if (values.length === 0) {
        throw new NewsletterError(
          `La hoja ${this.options.spreadsheetId} (${this.options.range}) está vacía`,
          'INGEST',
        );
      }
      const matrix = values.map((row) =>
        row.map((cell) => (cell === null || cell === undefined ? '' : String(cell))),
      );
      const headers = (matrix[0] ?? []).map((h) => h.trim());
      const width = headers.length;
      const rows = matrix.slice(1).map((row) => {
        const copy = row.slice(0, width);
        while (copy.length < width) copy.push('');
        return copy;
      });
      return { headers, rows: rows.filter((r) => r.some((c) => c.trim() !== '')) };
    } catch (error) {
      if (error instanceof NewsletterError) throw error;
      const message = (error as Error).message;
      throw new NewsletterError(
        `No se pudo leer la hoja (${this.options.range}): ${message}. Verifica el ID, el rango y que la hoja esté compartida con la cuenta de servicio.`,
        'INGEST',
      );
    }
  }
}
