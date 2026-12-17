import ExcelJS from 'exceljs';
import { getDocumentProxy, extractText } from 'unpdf';
import type { DocumentKind, ExtractedDocument } from './types.js';

const decoder = new TextDecoder('utf-8');

export function detectKind(contentType: string, url: string, bytes: Uint8Array): DocumentKind {
  const ct = contentType.toLowerCase();
  if (ct.includes('pdf')) return 'pdf';
  if (ct.includes('html')) return 'html';
  if (ct.includes('spreadsheetml') || ct.includes('ms-excel')) return 'xlsx';
  if (ct.includes('csv')) return 'csv';
  if (ct.startsWith('text/')) return 'text';

  // Si el servidor no dice el tipo, se mira el contenido.
  const head4 = bytes.slice(0, 4);
  if (head4[0] === 0x25 && head4[1] === 0x50 && head4[2] === 0x44 && head4[3] === 0x46) return 'pdf';
  if (head4[0] === 0x50 && head4[1] === 0x4b) return 'xlsx';
  const head = decoder.decode(bytes.slice(0, 400)).trim().toLowerCase();
  if (head.startsWith('<!doctype html') || head.startsWith('<html') || head.includes('<table')) return 'html';
  if (url.toLowerCase().split('?')[0]?.endsWith('.csv')) return 'csv';
  return 'unknown';
}

function decodeEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&aacute;/gi, 'á')
    .replace(/&eacute;/gi, 'é')
    .replace(/&iacute;/gi, 'í')
    .replace(/&oacute;/gi, 'ó')
    .replace(/&uacute;/gi, 'ú')
    .replace(/&ntilde;/gi, 'ñ')
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)));
}

/** HTML -> texto conservando la estructura de tablas (celdas separadas por `|`, filas por salto). */
export function htmlToText(html: string): string {
  const withoutNoise = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ');
  const withMarkers = withoutNoise
    .replace(/<\/(td|th)>/gi, ' | ')
    .replace(/<\/(tr|p|div|li|h[1-6])>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n');
  const stripped = withMarkers.replace(/<[^>]+>/g, ' ');
  return decodeEntities(stripped)
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t\u00a0]+/g, ' ').replace(/(\s*\|\s*)+$/, '').trim())
    .filter((line) => line !== '')
    .join('\n');
}

async function pdfToText(bytes: Uint8Array): Promise<string> {
  const pdf = await getDocumentProxy(bytes);
  try {
    const result = await extractText(pdf, { mergePages: true });
    return Array.isArray(result.text) ? result.text.join('\n') : result.text;
  } finally {
    const destroy = (pdf as unknown as { destroy?: () => Promise<void> }).destroy;
    if (typeof destroy === 'function') await destroy.call(pdf);
  }
}

async function xlsxToText(bytes: Uint8Array): Promise<string> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(bytes) as unknown as ExcelJS.Buffer);
  const lines: string[] = [];
  for (const sheet of workbook.worksheets) {
    lines.push(`# ${sheet.name}`);
    sheet.eachRow({ includeEmpty: false }, (row) => {
      const cells: string[] = [];
      for (let c = 1; c <= Math.max(sheet.columnCount, row.cellCount); c += 1) {
        const value = row.getCell(c).value;
        cells.push(value === null || value === undefined ? '' : String(value).trim());
      }
      while (cells.length > 0 && cells[cells.length - 1] === '') cells.pop();
      if (cells.some((cell) => cell !== '')) lines.push(cells.join(' | '));
    });
  }
  return lines.join('\n');
}

export async function extractDocument(document: {
  contentType: string;
  url: string;
  bytes: Uint8Array;
}): Promise<ExtractedDocument> {
  const kind = detectKind(document.contentType, document.url, document.bytes);
  switch (kind) {
    case 'pdf':
      return { kind, text: await pdfToText(document.bytes) };
    case 'html':
      return { kind, text: htmlToText(decoder.decode(document.bytes)) };
    case 'xlsx':
      return { kind, text: await xlsxToText(document.bytes) };
    case 'csv':
    case 'text':
      return { kind, text: decoder.decode(document.bytes) };
    default:
      return { kind: 'unknown', text: decoder.decode(document.bytes.slice(0, 200_000)) };
  }
}
