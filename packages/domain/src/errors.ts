export type ErrorCode =
  | 'CONFIG'
  | 'INGEST'
  | 'MARKET_DATA'
  | 'ANALYSIS'
  | 'RENDER'
  | 'IO';

/** Error con código estable para traducirlo a exit code y a `manifest.status`. */
export class NewsletterError extends Error {
  readonly code: ErrorCode;

  constructor(message: string, code: ErrorCode) {
    super(message);
    this.name = 'NewsletterError';
    this.code = code;
  }
}
