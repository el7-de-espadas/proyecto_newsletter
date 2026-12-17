import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { extractDocument, htmlToText, detectKind } from './extract.js';

describe('htmlToText', () => {
  it('conserva filas y celdas de una tabla', () => {
    const html =
      '<html><body><h1>Ficha</h1><table><tr><td>Bono España 2032</td><td>30,00 %</td></tr><tr><td>Bono Francia 2034</td><td>25,00 %</td></tr></table></body></html>';
    const text = htmlToText(html);
    expect(text).toContain('Ficha');
    expect(text).toContain('Bono España 2032 | 30,00 %');
    expect(text).toContain('Bono Francia 2034 | 25,00 %');
  });

  it('quita scripts, estilos y entidades', () => {
    const html = '<style>.x{}</style><script>alert(1)</script><p>Valor&nbsp;liquidativo &amp; m&aacute;s</p>';
    const text = htmlToText(html);
    expect(text).toBe('Valor liquidativo & más');
  });
});

describe('detectKind', () => {
  it('detecta por content-type y por firma de bytes', () => {
    expect(detectKind('application/pdf', 'x', new Uint8Array())).toBe('pdf');
    expect(detectKind('text/html', 'x', new Uint8Array())).toBe('html');
    expect(detectKind('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'x', new Uint8Array())).toBe('xlsx');
    expect(detectKind('application/octet-stream', 'x', new Uint8Array([0x25, 0x50, 0x44, 0x46]))).toBe('pdf');
    expect(detectKind('application/octet-stream', 'x', new Uint8Array([0x50, 0x4b, 0x03, 0x04]))).toBe('xlsx');
  });
});

describe('extractDocument', () => {
  it('extrae texto de un PDF real con unpdf', async () => {
    const bytes = new Uint8Array(await readFile('fixtures/fichas/ejemplo-dummy.pdf'));
    const result = await extractDocument({ contentType: 'application/pdf', url: 'ejemplo.pdf', bytes });
    expect(result.kind).toBe('pdf');
    expect(result.text.toLowerCase()).toContain('dummy pdf file');
  });

  it('extrae texto de la ficha HTML de ejemplo', async () => {
    const bytes = new Uint8Array(await readFile('fixtures/fichas/fondo-renta-fija.html'));
    const result = await extractDocument({ contentType: 'text/html', url: 'ficha.html', bytes });
    expect(result.kind).toBe('html');
    expect(result.text).toContain('15,42 EUR');
    expect(result.text).toContain('Bono España 2032 | 30,00 %');
  });
});
