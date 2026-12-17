# Contrato de datos

> Versión del esquema de salida: **1.0.0**. Cualquier cambio incompatible sube la versión y se anota aquí.

## 1. Entrada: el portafolio en el sheet

Una fila por posición. La primera fila son encabezados. El orden de las columnas es indiferente: el mapeo vive en `config/newsletter.config.json` → `sheet.columns`.

### 1.1 Columnas canónicas

| Canónica | Obligatoria | Tipo | Ejemplo | Notas |
|---|---|---|---|---|
| `name` | sí | texto | `Apple Inc.` | Si falta, se usa el símbolo |
| `symbol` | una de las dos | texto | `AAPL` | Símbolo del proveedor de precios |
| `isin` | una de las dos | texto | `ES0113900J37` | Alternativa para fondos |
| `kind` | no | texto | `equity`, `etf`, `fund`, `bond`, `cash`, `crypto`, `other` | Admite alias en español (`accion`, `fondo`, `bono`, `liquidez`) |
| `quantity` | sí\* | número | `150` | \*Obligatoria siempre. En bonos cotizados en % del nominal: `nominal / 100` |
| `value` | sí\* | número | `24500.50` | Valor de mercado en la moneda base |
| `unitPrice` | no | número | `163.34` | Si no viene, se deriva `value / quantity` |
| `currency` | no | ISO-4217 | `USD` | Por defecto, la moneda base |
| `sector` | no | texto | `Tecnología` | Para el desglose sectorial |
| `country` | no | ISO-3166-1 alfa-2 o texto | `US` | Para el desglose geográfico |
| `assetClass` | no | texto | `Renta variable` | Si falta, se usa `kind` |
| `link` | sí para fondos/bonos | URL | `https://…/ficha.pdf` | Ficha técnica (PDF/HTML/XLSX): de ahí salen VL y composición. Solo `http(s)`; ruta local solo con `documents.allowLocalFiles` |

### 1.2 Reglas de normalización

- **Números**: se aceptan `1.234,56`, `1,234.56`, `$ 1.234,56`, `(1.234,56)` como negativo. Ambiguo `1.234` se interpreta como decimal (se documenta en el warning del run si se detecta).
- **Encabezados**: se comparan sin acentos, minúsculas, sin espacios ni signos (`"Valor de Mercado"` ≡ `valor_de_mercado`).
- **Filas descartadas** (nunca se inventan datos): sin identificador (ni `symbol` ni `isin`), cantidad y valor ambos vacíos, valor ≤ 0 o cantidad < 0. Cada descarte produce un `warning` con número de fila.
- **Duplicados**: mismo `symbol`/`isin` en dos filas se agregan sumando `value` y `quantity`, con warning.

### 1.3 Ejemplo

```csv
nombre;ticker;isin;tipo;cantidad;valor_mercado;moneda;sector;pais;clase_activo
Apple Inc.;AAPL;;accion;150;24500,50;USD;Tecnologia;US;Renta variable
iShares Core MSCI World;IWDA;IE00B4L5Y983;etf;320;31020,00;EUR;Multisector;IE;Renta variable
Fondo Renta Fija Global;;ES0113900J37;fondo;1200;18480,00;EUR;Renta fija;ES;Renta fija
Liquidez EUR;;;;1;5200,00;EUR;;;Efectivo
```

---

## 2. Salida: `runs/<YYYY-MM-DD>/newsletter.json`

```jsonc
{
  "schemaVersion": "1.0.0",
  "generatedAt": "2026-12-11T11:00:00.000Z",
  "title": "Newsletter semanal de portafolio",
  "portfolio": {
    "name": "Cartera modelo",
    "baseCurrency": "USD",
    "weightsAsOf": "2026-12-10",
    "source": { "kind": "csv", "ref": "fixtures/cartera-ejemplo.csv" }
  },
  "window": { "start": "2026-12-03", "end": "2026-12-10", "days": 7, "label": "Semana del 3 al 10 de diciembre de 2026" },
  "totals": {
    "startValue": 79148.2,
    "endValue": 80312.44,
    "absoluteChange": 1164.24,
    "periodReturnPct": 1.47,
    "coveragePct": 96.2,
    "positionsTotal": 4,
    "positionsResolved": 3
  },
  "display": [
    {
      "currency": "COP",
      "fxRate": 3490.32,
      "fxDate": "2026-12-10",
      "startValue": 721770204.6,
      "endValue": 709343038.89,
      "absoluteChange": -12427165.71,
      "periodReturnPct": -1.72
    }
  ],
  "lookThrough": {
    "enabled": true,
    "decompositionPct": 34.11,
    "totalValue": 203231.52,
    "rows": [
      { "key": "AAPL", "name": "Apple Inc.", "symbol": "AAPL", "sector": "Tecnologia", "country": "US",
        "directPct": 25.0, "viaVehiclesPct": 1.17, "effectivePct": 26.18, "vehicles": ["IWDA.AS"] }
    ],
    "bySector": [ { "key": "Tecnologia", "weightPct": 41.16 } ],
    "byCountry": [ { "key": "US", "weightPct": 65.54 } ],
    "vehicles": [
      { "instrumentId": "IWDA.AS", "name": "iShares Core MSCI World", "source": "yahoo topHoldings",
        "asOf": "2026-09-30", "entries": 11, "weightPct": 23.45 }
    ],
    "warnings": []
  },
  "movers": {
    "gainers": [ /* Mover[] ordenados desc por contributionPct */ ],
    "losers":  [ /* Mover[] ordenados asc por contributionPct */ ],
    "all":     [ /* Mover[] ordenados por peso desc */ ]
  },
  "breakdowns": {
    "byAssetClass": [ { "key": "Renta variable", "weightPct": 70.1, "periodReturnPct": 2.1, "contributionPct": 1.47, "positions": 2 } ],
    "bySector": [], "byCountry": [], "byCurrency": []
  },
  "concentration": { "top5Pct": 100.0, "hhi": 0.31, "positionsCount": 4 },
  "topPositions": [ { "name": "iShares Core MSCI World", "weightPct": 39.2 } ],
  "unresolved": [ { "instrumentId": "ES0113900J37", "name": "Fondo Renta Fija Global", "reason": "sin proveedor que resuelva el ISIN" } ],
  "documents": [
    {
      "instrumentId": "ES0113900J37",
      "url": "https://gestora.example/fichas/ES0113900J37.pdf",
      "status": "parsed",
      "contentType": "application/pdf",
      "bytes": 184320,
      "sha256": "9f2c…",
      "fetchedAt": "2026-12-11T11:00:03.120Z",
      "cacheHit": false,
      "nav": { "value": 15.42, "currency": "EUR", "date": "2026-12-10" },
      "compositionEntries": 4,
      "notes": ["VL detectado: 15.42 EUR (2026-12-10)", "Composición detectada: 4 líneas, suma 90.00 %"]
    }
  ],
  "highlights": [
    "El portafolio avanzó 1,47 % en la semana, impulsado por Apple Inc. (+0,32 pp).",
    "El mayor lastre fue X (-0,11 pp).",
    "1 posición sin precio (2,3 % del valor): Fondo Renta Fija Global."
  ],
  "methodology": {
    "periodReturn": "endPrice / startPrice - 1 usando cierres ajustados en la fecha de corte y el último cierre disponible <= inicio de ventana",
    "contribution": "peso inicial (sobre posiciones resueltas) x retorno del periodo; atribución de primer orden, ignora flujos y rebalanceos intra-semana",
    "fx": "si la moneda difiere de la base, los precios se convierten con el par spot del inicio y del fin de la ventana"
  },
  "sources": [ { "name": "yahoo", "quotes": 2 }, { "name": "fixture", "quotes": 1 } ],
  "warnings": [ "AAPL: sin dato en la fecha exacta del corte, se usó 2026-12-09" ]
}
```

### 2.0 `display[]` y `lookThrough`

| Campo | Descripción |
|---|---|
| `display[].currency` | Moneda de presentación (p. ej. `COP`). La base del cálculo sigue siendo `portfolio.baseCurrency`. |
| `display[].fxRate`, `fxDate` | Tipo de cambio de cierre y su fecha. |
| `display[].startValue`/`endValue` | Totales convertidos **cada extremo con el FX de su fecha**: la variación incluye el efecto cambiario. |
| `lookThrough.decompositionPct` | % del valor del portafolio con composición conocida del vehículo. |
| `lookThrough.rows[]` | Subyacentes consolidados: `directPct` (posición directa) + `viaVehiclesPct` (a través de fondos/ETFs) = `effectivePct`. |
| `lookThrough.bySector` / `byCountry` | Exposición agregada de los subyacentes (no del vehículo). |
| `lookThrough.vehicles[]` | Qué vehículos se descompusieron, con fuente, fecha de la composición y nº de líneas. |

Si `lookThrough.enabled = false`, el campo llega como `null`.

### 2.0b `documents[]` (fichas técnicas enlazadas)

| Campo | Descripción |
|---|---|
| `instrumentId`, `url` | Posición y enlace tal como viene en el sheet. |
| `status` | `parsed` (se extrajo VL o composición), `fetched-not-parsed` (descargó pero no se reconoció nada) o `error` (no se pudo descargar/leer). |
| `contentType`, `bytes`, `sha256`, `fetchedAt`, `cacheHit` | Trazabilidad del archivo descargado. |
| `nav` | Valor liquidativo detectado, con moneda y fecha si aparecen en la ficha. |
| `compositionEntries` | Nº de líneas de composición extraídas. |
| `notes` | Qué encontró el parser y avisos. |

La composición y el VL de la ficha alimentan el look-through y los precios (fuente `factsheet`, calidad `medium`).

### 2.1 `Mover`

| Campo | Tipo | Descripción |
|---|---|---|
| `instrumentId` | string | `symbol` o `isin` normalizado |
| `name` | string | Nombre de la posición |
| `kind`, `currency` | string | Del modelo canónico |
| `weightPct` | number | Peso en el portafolio a la fecha del snapshot (0–100) |
| `startPrice`, `endPrice` | number | En moneda base, tras FX |
| `periodReturnPct` | number | Retorno del periodo (0–100) |
| `contributionPct` | number | Aporte a la rentabilidad del portafolio en puntos porcentuales |
| `valueStart`, `valueEnd` | number | Valor de la posición en los extremos de la ventana |
| `priceDateStart`, `priceDateEnd` | string | Fecha real del dato usado (puede no coincidir con la ventana) |
| `source`, `quality` | string | `yahoo`/`fixture`/`manual`/`factsheet`; `high`/`medium`/`low` |

### 2.2 `manifest.json`

```jsonc
{
  "runId": "2026-12-11T11-00-02Z",
  "status": "degraded",              // ok | degraded | failed
  "exitCode": 0,
  "schemaVersion": "1.0.0",
  "startedAt": "...", "finishedAt": "...", "durationMs": 3120,
  "counts": { "holdings": 4, "resolved": 3, "unresolved": 1 },
  "coveragePct": 96.2,
  "minCoveragePct": 90,
  "sources": [ { "name": "yahoo", "quotes": 2, "errors": 0 } ],
  "warnings": ["..."],
  "artifacts": { "json": "newsletter.json", "markdown": "newsletter.md", "html": "newsletter.html" }
}
```

`status`:

- `ok` — cobertura ≥ `quality.minCoveragePct` y todas las posiciones con precio.
- `degraded` — se generaron todos los artefactos pero falta cobertura o hay posiciones en `unresolved`. Las calidades `medium`/`low` y los ajustes de fecha quedan en `warnings`, no degradan por sí solos.
- `failed` — no hay artefactos utilizables (sin portafolio, configuración inválida, error fatal). Exit code 1.

---

## 3. Archivos de configuración

### `config/newsletter.config.json`

```jsonc
{
  "portfolio": { "name": "Cartera modelo", "baseCurrency": "USD" },
  "period": { "days": 7, "timezone": "America/Bogota" },
  "sheet": {
    "columns": { "name": "nombre", "symbol": "ticker", "isin": "isin", "kind": "tipo",
                 "quantity": "cantidad", "value": "valor_mercado", "currency": "moneda",
                 "sector": "sector", "country": "pais", "assetClass": "clase_activo" }
  },
  "providers": { "order": ["fixtures", "yahoo"], "cacheTtlHours": 12, "retries": 2 },
  "quality": { "minCoveragePct": 90, "topMovers": 5 },
  "output": { "dir": "runs", "title": "Newsletter semanal de portafolio" }
}
```

### `config/symbol-map.json`

Mapea el identificador del sheet al símbolo del proveedor: `{ "IWDA": "IWDA.AS", "ES0113900J37": null }`. Permite arreglar símbolos sin tocar el sheet.

### `config/overrides.json`

Precios puestos a mano (fondos sin API): `{ "ES0113900J37": { "price": 15.42, "startPrice": 15.31, "asOf": "2026-12-10", "note": "VL ficha gestora" } }`. Un override queda con `quality: low` y se declara en el JSON.
