# Plantilla de la hoja del portafolio

Esta es la estructura que el pipeline entiende sin tocar código. Si tu hoja actual cambia de nombres, o adaptas la hoja a esta plantilla, o ajustas el mapeo en `config/newsletter.config.json` → `sheet.columns` (no hay que programar nada en ningún caso).

Archivo listo para copiar: **`fixtures/plantilla-cartera.csv`** (ábrelo con Excel/Sheets y pégalo o súbelo como hoja).

---

## 1. Reglas de oro

1. **Una fila = una posición.** Sin filas de totales, subtotales, títulos ni filas vacías en medio.
2. La **primera fila** son los encabezados.
3. Nada de celdas combinadas ni de fórmulas que devuelvan texto con símbolos raros: `1.234,56`, `1234.56`, `$ 1.234,56` se interpretan bien; `"pendiente"` no.
4. El **corte** lo pone el run (`--as-of`), no la hoja. La hoja debe reflejar la posición vigente.
5. `cantidad` debe ser **coherente con el precio** del instrumento:
   - acciones/ETFs: número de títulos,
   - fondos: participaciones,
   - **bonos cotizados en % del nominal: `cantidad = nominal / 100`** (si tienes 50.000 de nominal y el precio es 98,75, la cantidad es 500 → 500 × 98,75 = 49.375).
   - liquidez: la cantidad y el valor que correspondan (normalmente 1 y el saldo).

## 2. Encabezados que propongo

| # | Encabezado | Obligatoria | Ejemplo | Para qué |
|---|---|---|---|---|
| 1 | `nombre` | sí | `Apple Inc.` | Nombre legible en el newsletter |
| 2 | `ticker` | sí\* | `AAPL`, `IWDA.AS` | Símbolo del proveedor de precios |
| 3 | `isin` | sí\* | `IE00B4L5Y983` | Alternativa para fondos y bonos |
| 4 | `tipo` | sí | `accion`, `etf`, `fondo`, `bono`, `liquidez` | Define cómo se trata |
| 5 | `cantidad` | sí | `150` | Base del cálculo de retorno |
| 6 | `valor_mercado` | sí\*\* | `50815.50` | Peso en el portafolio, **en USD** |
| 7 | `moneda` | sí | `USD`, `EUR` | Moneda en la que **cotiza** el instrumento |
| 8 | `sector` | recomendada | `Tecnologia` | Desglose sectorial |
| 9 | `pais` | recomendada | `US`, `IE` | Desglose geográfico |
| 10 | `clase_activo` | recomendada | `Renta variable` | Desglose por clase |
| 11 | `link` | sí para fondos y bonos | `https://…/ficha.pdf` | Ficha técnica: de ahí salen el VL y la composición (§6) |
| 12 | `precio` | opcional | `338.77` | Si no tienes `valor_mercado`, se calcula `cantidad × precio` |

\* Al menos una de `ticker` o `isin`.
\*\* Obligatoria salvo que existan `cantidad` y `precio`.

Los nombres se pueden cambiar (`nombrecito`, `Valor de Mercado`, `Ticker`…): el mapeo y los alias lo resuelven, y si no, se ajusta `sheet.columns`.

## 3. Ejemplo completo (6 posiciones, USD base)

```csv
nombre;ticker;isin;tipo;cantidad;valor_mercado;moneda;sector;pais;clase_activo;link
Apple Inc.;AAPL;US0378331005;accion;150;50815,50;USD;Tecnologia;US;Renta variable;
Microsoft Corp.;MSFT;US5949181045;accion;60;28338,00;USD;Tecnologia;US;Renta variable;
iShares Core MSCI World;IWDA.AS;IE00B4L5Y983;etf;320;47641,33;EUR;Multisector;IE;Renta variable;
Fondo Renta Fija Global;;ES0113900J37;fondo;1200;21686,69;EUR;Renta fija;ES;Renta fija;https://gestora.example/fondos/ES0113900J37/ficha.pdf
Bono Soberano US 2032;US91282CJL63;;bono;500;49550,00;USD;Renta fija;US;Renta fija;https://emisor.example/bono/US91282CJL63
Liquidez USD;;;;1;5200,00;USD;;;Efectivo;
```

Nota: `valor_mercado` va en **USD** (moneda base) aunque el instrumento cotice en EUR; así los pesos del portafolio cuadran con lo que ves en tu extracto. El pipeline recalcula los valores del periodo con los precios de mercado y convierte con el FX del día.

## 4. Qué pasa con cada tipo

| Tipo | Precio que se busca | Si no aparece |
|---|---|---|
| `accion`, `etf` | Yahoo por ticker (`AAPL`, `IWDA.AS`, `SAN.MC`…) | queda en `unresolved` y baja la cobertura |
| `fondo` | Primero su **ficha técnica** (columna `link`); si no hay link, Yahoo no resuelve ISIN (HTTP 404) → `overrides.json` | `unresolved` con el motivo en el JSON |
| `bono` | Su **ficha técnica** (`link`) o `overrides.json` con el precio de cierre; no hay fuente pública genérica por ISIN | `unresolved` |
| `liquidez` | No aplica: vale lo que diga la hoja y su retorno es 0 por definición | — |

**Overrides** (`config/overrides.json`, no se versiona porque lleva precios):

```json
{
  "ES0113900J37": { "price": 15.42, "startPrice": 15.31, "asOf": "2026-12-10", "note": "VL ficha gestora" },
  "US91282CJL63": { "price": 99.10, "startPrice": 98.75, "asOf": "2026-12-10", "note": "cierre del bono" }
}
```

Con `price` y `startPrice` el sistema calcula el retorno del periodo; con solo `price` no puede (y lo dice, no lo inventa).

## 5. Cómo dejarla lista

1. Crea una pestaña llamada **`Cartera`**.
2. Pega los encabezados del punto 2 en la fila 1.
3. Pega tus posiciones desde la fila 2. Nada de totales al final.
4. Comparte la hoja con la cuenta de servicio (ver `docs/CREDENCIALES_GOOGLE.md`).
5. Primera prueba:

```cmd
pnpm newsletter -- --source gsheets --range "Cartera!A1:K300" --as-of 2026-12-10
```

6. Lee `runs\<fecha>\manifest.json`: si hay columnas mal mapeadas lo dice con nombre y apellido, y `newsletter.json` lista las filas descartadas con su motivo.

## 6. Columna `link`: qué hace el pipeline con ella

Para cada posición con `link`, el run:

1. **Descarga** el documento (PDF, HTML o XLSX) con timeout, tamaño máximo y caché en disco (7 días).
2. **Extrae el texto** (PDF con `unpdf`, HTML conservando celdas, XLSX por hojas).
3. **Busca** el valor liquidativo (VL/NAV) con su fecha y la **tabla de composición** (nombre + peso %) si existe.
4. **Usa el VL** como precio del instrumento (fuente `factsheet`, calidad `medium`) y la **composición** para el look-through.
5. Deja **constancia** en `newsletter.json` → `documents[]` (URL, fecha de descarga, hash, VL detectado, nº de líneas) y en la sección «Fichas técnicas consultadas».

**Detalle importante:** una ficha trae **un solo** VL (la foto del día). Para calcular el retorno del periodo hace falta el VL anterior, así que el pipeline mantiene un **historial local** (`documents.navHistoryPath`):

- Cada run añade el VL del día → desde la segunda semana hay dos puntos.
- La primera vez se arranca con `documents.navHistorySeedPaths` (JSON con el VL de la semana previa) o con `config/overrides.json`.

```json
{ "ES0113900J37": [ { "date": "2026-12-03", "value": 15.31, "currency": "EUR" } ] }
```

**Seguridad:** solo URLs `http(s)`; se bloquean IPs privadas/localhost y esquemas como `javascript:`. Las rutas locales solo se permiten con `documents.allowLocalFiles: true` (demo y pruebas).

Si el link no se puede leer o no contiene VL, la posición queda en `unresolved` con el motivo exacto — no se inventa nada.

### 6.1 Excel

El mismo formato sirve para un libro `.xlsx`/`.xlsm`:

```cmd
pnpm newsletter -- --source xlsx --file cartera.xlsx --sheet-name Cartera --as-of 2026-12-10
```

Si la celda `link` es un hipervínculo de Excel con texto visible distinto («Ver ficha» → `https://…`), se toma la URL.

## 7. Composición para el look-through

El desglose de "qué hay dentro" de cada fondo/ETF se toma, en este orden, de:

1. `config/composiciones.json` (lo que pongas tú, manda).
2. La **composición de la ficha técnica** enlazada en `link`.
3. Yahoo `topHoldings` (solo ETFs que Yahoo cubra; trae las mayores posiciones).

```json
{
  "ES0113900J37": {
    "source": "Ficha de la gestora",
    "asOf": "2026-11-30",
    "entries": [
      { "name": "Bono España 2032", "weight": 30, "sector": "Renta fija soberana", "country": "ES" },
      { "name": "Bono Francia 2034", "weight": 25, "sector": "Renta fija soberana", "country": "FR" }
    ]
  }
}
```

Si los pesos no suman 100, el resto se agrupa como `Resto del vehículo (ID)` — visible en el informe, no escondido. Verifica qué tiene Yahoo para un vehículo con:

```cmd
pnpm check:composition -- IWDA.AS
```
