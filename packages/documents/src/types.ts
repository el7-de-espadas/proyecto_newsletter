export interface DocumentsConfig {
  enabled: boolean;
  cacheDir: string;
  cacheTtlHours: number;
  timeoutMs: number;
  retries: number;
  maxBytes: number;
  allowLocalFiles: boolean;
  navHistoryPath: string;
  /** Rutas de solo lectura para sembrar el historial de VL la primera vez. */
  navHistorySeedPaths: string[];
  userAgent: string;
}

export type DocumentKind = 'pdf' | 'html' | 'xlsx' | 'csv' | 'text' | 'unknown';

export interface FetchedDocument {
  url: string;
  finalUrl: string;
  contentType: string;
  bytes: number;
  sha256: string;
  fetchedAt: string;
  cacheHit: boolean;
  body: Uint8Array;
}

export interface ExtractedDocument {
  kind: DocumentKind;
  text: string;
}

export interface FactsheetNav {
  value: number;
  currency?: string;
  date?: string;
}

export interface ParsedFactsheet {
  nav?: FactsheetNav;
  /** Líneas de composición detectadas (peso en %, 0-100). */
  composition: Array<{ name: string; weight: number; symbol?: string; isin?: string }>;
  notes: string[];
  warnings: string[];
}
