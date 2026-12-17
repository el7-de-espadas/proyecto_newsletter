# Arquitectura — Newsletter financiero semanal

> Estado: **propuesta para aprobación** (v0.1, 2026-12-11)
> Alcance de este documento: cómo se obtiene la cartera, cómo se resuelven precios de subyacentes, cómo se calcula el movimiento del periodo y cómo se emiten insumos estructurados para redactar el newsletter.

---

## 1. Problema y objetivo real

Cada semana hay que publicar un newsletter financiero que explique **qué pasó con el portafolio y con sus subyacentes**.
El insumo vive hoy en un Google Sheet que alguien mantiene a mano. El trabajo manual es: abrir el sheet, buscar precio de cada subyacente en internet o en la ficha del fondo, calcular cuánto se movió cada posición, y redactar.

Lo que automatizamos **no es la redacción**, es la **producción del insumo**: un artefacto estructurado, fechado y auditable, con el desglose de movimientos, la configuración del portafolio y la trazabilidad de cada dato (de dónde salió cada precio y qué tan confiable es).

**Se sabrá que quedó bien** cuando, ejecutando un único comando (o el cron), se produzcan en `runs/<fecha>/`:

1. `newsletter.json` — el insumo estructurado, validado contra un esquema.
2. `newsletter.md` — versión legible para redactar/pegar.
3. `newsletter.html` — versión presentable.
4. `manifest.json` — cobertura, warnings, fuentes y tiempos del run.

…y el proceso termine con código 0 incluso si un precio falta (degradando con aviso, no reventando).

---

## 2. Alcance

**Dentro:**

- Lectura del portafolio desde Google Sheets (API) o desde CSV/XLSX exportado o fixture local.
- Normalización a un **modelo canónico** con mapeo de columnas configurable.
- Resolución de precios por cadena de proveedores (`fixtures` → `yahoo` → `manual` → `factsheet`).
- Cálculo de: rentabilidad del periodo por posición, contribución a la rentabilidad, movimientos top/bottom, configuración del portafolio (clase de activo, sector, país, moneda, concentración).
- Validación de calidad: cobertura por valor de mercado, datos faltantes, monedas sin FX.
- Emisión de JSON + Markdown + HTML + manifest.
- Ejecución programada semanal (GitHub Actions o Programador de tareas de Windows).

**Fuera (explícito para no prometer de más):**

- Redacción automática con LLM y envío de correo (fase 6, encaja después: consume `newsletter.json`).
- Conexión a un core bancario/custodio.
- Valoración fiscal, TWR/MWR exactos, atribución Brinson completa.
- Fichas de fondos en PDF: se define la interfaz y el punto de extensión; la extracción real es fase 4.
- Backtesting histórico del newsletter.

---

## 3. Decisiones de arquitectura (con alternativa descartada)

### ADR-001 — Monorepo TypeScript con pnpm workspaces

**Elegido:** TypeScript + pnpm workspaces + `tsx` (ejecución) + `vitest` (pruebas) + `zod` (validación de contratos).

**Alternativa descartada:** Python + `uv` workspaces (mejor ecosistema para datos: `pandas`, `yfinance`, `pdfplumber`).
**Por qué se descartó:** en esta máquina **Python no está instalado** (solo el alias de Microsoft Store, que no ejecuta nada) y `uv` sí está pero obligaría a instalar un intérprete adicional para el cron; Node 24 y pnpm ya están operativos. Además todo el trabajo pesado aquí es I/O (Sheets, HTTP, PDF) y renderizado, no cálculo matricial. Si el análisis se vuelve estadístico, se puede añadir un servicio Python aparte que consuma `newsletter.json` sin tocar el pipeline.

### ADR-002 — Contrato de datos explícito y versionado (`schemaVersion`)

El sheet puede cambiar de columnas sin avisar. Por eso: **mapeo de columnas en configuración** (`config/newsletter.config.json` → `sheet.columns`) + **validación con zod** + `schemaVersion` en cada salida. Un cambio de columnas es un cambio de configuración, no de código.

### ADR-003 — Cadena de proveedores de precios, no un proveedor único

Ninguna fuente gratuita cubre acciones US + ETFs + fondos europeos (ISIN) con calidad homogénea.
**Elegido:** interfaz `QuoteProvider` y resolución por prioridad configurable, con **cache en disco** y **override manual** (`config/overrides.json`) para lo que ninguna API resuelva.
Consecuencia honesta: si un fondo español solo está en su ficha PDF, hasta la fase 4 ese subyacente sale como `unresolved` y el run se marca `degraded` con el % de cobertura.

### ADR-004 — El dato siempre lleva procedencia

Cada precio arrastra `source` (`yahoo`, `fixture`, `manual`, `factsheet`) y `quality` (`high`/`medium`/`low`). Sin esto el newsletter no es auditable y no se puede defender un número frente a un cliente.

### ADR-006 — Look-through con la mejor fuente disponible y el resto declarado

El desglose "en subyacentes" de un ETF/fondo exige composición. **Elegido:** interfaz `CompositionProvider` con dos implementaciones (manual en `config/composiciones.json`, Yahoo `topHoldings`) y reglas explícitas:

- Si los pesos publicados no suman 100, el resto se agrupa como `Resto del vehículo (ID)`: no se inflan los pesos ni se pierde valor.
- Si un vehículo no tiene composición, entra como **posición directa** y se avisa (`decompositionPct` baja).
- El peso efectivo del subyacente suma posiciones directas + lo que se tiene a través de vehículos; el método se publica en `methodology` del JSON.

**Verificado el 2026-12-11:** Yahoo `topHoldings` devuelve composición real para `IWDA.AS` (Apple 5,97 %, NVIDIA 4,03 %) y `VOO` (Apple 7,70 %) usando cookie + crumb. Es un endpoint no oficial: por eso hay cache en disco y fallback manual.

### ADR-007 — Moneda base USD, presentación multi-moneda con FX explícito

Se calcula en **USD** (base) y se publica además en **COP**. Cada extremo de la ventana se convierte con el tipo de cambio de **su fecha** (`USDCOP=X`), de modo que la variación en COP incluye el efecto cambiario; si no hay tipo de cambio, esa moneda no se publica y queda el aviso. Nunca se asume 1.

### ADR-008 — La ficha técnica enlazada en el sheet es una fuente de primera clase

El sheet trae una columna `link` con la ficha del fondo/bono. **Elegido:** un paquete propio (`@nl/documents`) con cuatro piezas desacopladas:

1. `DocumentFetcher`: descarga con timeout, reintentos, tamaño máximo, caché en disco y **bloqueo de IPs privadas/protocolos no http(s)** (el link lo mantiene una persona: se trata como entrada no confiable).
2. `extractDocument`: texto desde PDF (`unpdf`/pdf.js), HTML (conservando celdas de tabla) o XLSX (`exceljs`).
3. `parseFactsheet`: heurística conservadora de VL (valor liquidativo/NAV) con fecha y moneda, y de tabla de composición (≥ 3 líneas con `%` y suma razonable). Si no está seguro, no devuelve nada y lo dice.
4. `FactsheetService`: orquesta, registra cada documento en `documents[]` (URL, hash, estado, VL, nº de líneas) y alimenta dos providers: `FactsheetPriceProvider` (precios) y `FactsheetCompositionProvider` (look-through).

**Consecuencia clave:** una ficha es una foto de **un** día. El retorno necesita el VL anterior, por eso hay un **historial local de VL** (`navHistoryPath` + `navHistorySeedPaths`) que cada run amplía. Primera semana sin historial → `unresolved`, no un retorno inventado.

**Limitación honesta:** el parser genérico cubre tablas simples; fichas reales con layouts complejos (dos columnas, tablas partidas en PDF) necesitan adaptadores por emisor. Ver «Refactor pendiente» en `PLAN_IMPLEMENTACION.md`.

### ADR-005 — Fallar suave, avisar fuerte

Un subyacente sin precio **no aborta** el run. Se reporta en `manifest.warnings`, se excluye del cálculo (nunca se asume precio plano ni se rellena con 0 %) y se publica el % de cobertura. El run solo falla si no hay portafolio legible o si la cobertura cae por debajo de `quality.minCoveragePct`.

---

## 4. Vista de componentes

```
                    ┌───────────────────────────┐
   Google Sheets ──▶│  @nl/ingest               │
   CSV / fixture ──▶│  SheetSource → Canonical  │──▶ PortfolioSnapshot (validado)
                    └───────────────────────────┘
                                  │
                                  ▼
                    ┌───────────────────────────┐
   Yahoo / fixtures │  @nl/marketdata           │
   overrides / PDF ─▶│  ProviderResolver + Cache │──▶ QuoteSeries[] / FxSeries
                    └───────────────────────────┘
                                  │
                                  ▼
                    ┌───────────────────────────┐
                    │  @nl/analysis             │──▶ PeriodAnalysis (movimientos,
                    │  retornos, atribución,    │    contribución, configuración,
                    │  concentración, cobertura │    concentración, cobertura)
                    └───────────────────────────┘
                                  │
                                  ▼
                    ┌───────────────────────────┐
                    │  @nl/report               │──▶ newsletter.json / .md / .html
                    └───────────────────────────┘
                                  │
                                  ▼
                    ┌───────────────────────────┐
                    │  @nl/pipeline + apps/cli  │──▶ runs/<fecha>/ + manifest.json
                    └───────────────────────────┘
                                  ▲
                    cron (GH Actions / Programador de tareas / Docker)
```

### Paquetes

| Paquete | Responsabilidad | No hace |
|---|---|---|
| `packages/domain` | Esquemas zod, tipos, errores, utilidades numéricas/fechas | I/O |
| `packages/ingest` | Leer sheet (Google/CSV), mapear columnas, normalizar | Calcular retornos |
| `packages/marketdata` | Proveedores, cache, cadena de resolución, override, FX (`fx.ts`), composición de vehículos (`composition.ts`, `yahoo-composition.ts`) | Interpretar el portafolio |
| `packages/documents` | Descargar y parsear las fichas enlazadas (`link`): PDF/HTML/XLSX → VL + composición; historial de VL | Decidir pesos ni retornos |
| `packages/analysis` | Periodo, retornos, contribución, desgloses, calidad, look-through (`lookthrough.ts`) | Escribir archivos |
| `packages/report` | Render JSON/MD/HTML | Buscar datos |
| `packages/pipeline` | Orquestar y persistir artefactos | Lógica de negocio |
| `apps/cli` | Parseo de argumentos, exit codes, salida por consola | Nada más |
| `apps/worker` | Punto de entrada del cron (`--source gsheets`) | Nada más |

Regla de dependencias: `domain ← ingest ← marketdata ← analysis ← report ← pipeline ← apps`. Sin ciclos.

---

## 5. Flujo de un run

1. **Carga de configuración** (`config/newsletter.config.json` + variables de entorno). Se valida con zod; configuración inválida = exit 2.
2. **Ingesta**: se leen filas del sheet, se mapean encabezados a columnas canónicas, se normalizan números (soporta `1.234,56` y `1,234.56`), fechas y monedas.
3. **Validación**: holdings con cantidad o valor ≤ 0 se descartan con warning; fila sin identificador (ticker/ISIN) se descarta con warning.
4. **Resolución de precios** por holding, en este orden:
   1. `overrides.json` (precio puesto a mano, `quality: low`, con nota).
   2. Cache en disco no vencida (`runs/.cache/<provider>/<símbolo>.json`, TTL configurable).
   3. Proveedores en el orden configurado (`factsheet`, `fixtures`, `yahoo`).
5. **FX** si `holding.currency ≠ baseCurrency` (par `EURUSD=X` en Yahoo). Sin FX → posición marcada, no convertida.
5b. **Fichas técnicas** (`link`): se descarga cada documento una vez por run, se extrae VL y composición, y se registra en `documents[]`.
6. **Cálculo del periodo**: fecha fin = `asOf` (por defecto, último día hábil ≤ hoy); fecha inicio = `asOf − period.days` (7 por defecto), ajustada al último dato disponible.
7. **Análisis**: retorno por posición, contribución (primer orden: peso inicial × retorno), top/bottom, desgloses por clase de activo/sector/país/moneda, concentración (top-5 y HHI), cobertura.
8. **Render**: `newsletter.json`, `newsletter.md`, `newsletter.html`.
9. **Manifest**: `status` (`ok` / `degraded` / `failed`), warnings, fuentes usadas, duración, versión del esquema.
10. **Exit code**: `0` ok o degradado (con aviso), `2` configuración inválida, `1` error fatal.

### Semántica de los cálculos (para que no haya sorpresas)

- `periodReturn = endPrice / startPrice − 1` sobre precios de cierre ajustados al cierre del periodo.
- `contribution = (startValue / totalStartValue) × periodReturn` — **atribución de primer orden**, ignora flujos y rebalanceos intra-periodo. Se documenta así en el propio JSON (`methodology`).
- Rentabilidad del portafolio del periodo = suma de contribuciones de las posiciones cubiertas (**no** es TWR exacto si hubo flujos; el sheet no trae flujos, por eso no se promete).
- Los pesos que se publican son los del **snapshot** (los del sheet); se declara `weightsAsOf`.

---

## 6. Contratos entre componentes

```ts
// ingest
interface SheetSource { readonly name: string; read(): Promise<RawRow[]> }        // RawRow = Record<string, string|number|null>
function toSnapshot(rows: RawRow[], cfg: SheetColumns, baseCurrency: string): PortfolioSnapshot

// marketdata
interface QuoteProvider {
  readonly name: string;
  supports(instrument: Instrument): boolean;
  getSeries(q: QuoteQuery): Promise<QuoteSeries | null>;   // null = "no lo tengo"
}
interface QuoteResolver { resolve(instrument: Instrument, window: DateWindow): Promise<ResolvedQuote> }

// analysis
function analyze(snapshot: PortfolioSnapshot, quotes: ResolvedQuote[], fx: FxTable, cfg): PeriodAnalysis

// report
function renderAll(a: PeriodAnalysis, meta: RunMeta): { json: object; markdown: string; html: string }

// pipeline
function runNewsletter(opts: RunOptions): Promise<RunResult>
```

Contrato detallado de columnas de entrada y del JSON de salida: **`docs/CONTRATO_DATOS.md`**.

---

## 7. Modelo canónico (resumen)

```
PortfolioSnapshot { asOf, baseCurrency, source, holdings[] }
  Holding { instrument{ id, name, kind, symbol?, isin?, currency, sector?, country?, assetClass? },
            quantity, value, unitPrice?, weight? }
ResolvedQuote { instrumentId, status: 'resolved'|'unresolved'|'fx-missing',
                startPrice?, endPrice?, periodReturn?, source, quality, notes[] }
PeriodAnalysis { window, totals{ startValue, endValue, periodReturn, coveragePct },
                 movers[], breakdowns{ byAssetClass, bySector, byCountry, byCurrency },
                 concentration{ top5Pct, hhi }, unresolved[], warnings[] }
```

---

## 8. Fuentes de datos

| Fuente | Uso | Estado verificado |
|---|---|---|
| Google Sheets API v4 (`googleapis` 191.x) | Lectura del portafolio | Documentación oficial + cliente instalado; **falta credencial y ID de hoja** |
| Yahoo Finance chart (`query1.finance.yahoo.com/v8/finance/chart`) | Acciones/ETFs/FX, histórico diario | **Probado el 2026-12-11**: `AAPL` 22 cierres, `IWDA.AS` 23 cierres en EUR, `ES0113900J37` (ISIN) → **HTTP 404**. No es API oficial: puede cambiar sin aviso → por eso hay cache + override |
| CSV/XLSX exportado del sheet | Alternativa sin credenciales (fase 1) | Soportado por `CsvFileSource` |
| Overrides manuales (`config/overrides.json`) | Fondos sin API | Soportado |
| Fichas de fondos (PDF: Morningstar / CNMV / gestora) | Fichas de fondos por ISIN | **Interfaz definida, extractor pendiente (fase 4)** |
| Yahoo `quoteSummary?modules=topHoldings` | Composición de ETFs (look-through) | **Probado el 2026-12-11**: `IWDA.AS`, `VOO` con 11 líneas; exige cookie + crumb |
| Yahoo `USDCOP=X`, `EURUSD=X` | Conversión a COP y a USD | **Probado el 2026-12-11** (TRM 3.490,32) |
| Bonos por ISIN/CUSIP | Precio de renta fija | **Sin fuente pública genérica**: override manual (ver fase 2b) |

Nota de realismo: para fondos de inversión europeos identificados por ISIN, Yahoo normalmente **no** sirve; de ahí el override y la fase 4 de PDF. Cuánto pesa eso depende de qué tenga el portafolio (pregunta abierta).

---

## 9. Seguridad y datos

- Credenciales **solo** por entorno: `GOOGLE_APPLICATION_CREDENTIALS` (ruta al JSON de service account) o `GOOGLE_SERVICE_ACCOUNT_JSON` (JSON en texto, para CI). Nunca en el repo; `.env` y `*.json` de credenciales van en `.gitignore`.
- Scope mínimo: `https://www.googleapis.com/auth/spreadsheets.readonly`.
- La cartera es información sensible: los artefactos de `runs/` van en `.gitignore` por defecto. Si se publican, se publica el Markdown, no el JSON con cantidades.
- Los logs no imprimen cantidades ni valores por defecto (`--verbose` sí, es decisión explícita).

---

## 10. Observabilidad y operación

- `manifest.json` por run: `status`, `warnings[]`, `coveragePct`, `sources[]`, `durationMs`, `gitSha` (si existe), `schemaVersion`.
- El cron falla (exit ≠ 0) solo por causas accionables: sin acceso al sheet, cobertura < umbral, configuración inválida. GH Actions notifica por correo al fallar.
- Reintentos: 2 con backoff exponencial en llamadas HTTP; sin reintentos infinitos.

---

## 11. Riesgos y mitigaciones

| Riesgo | Impacto | Mitigación |
|---|---|---|
| Yahoo cambia/limita el endpoint no oficial | Alto | Cache + override + interfaz de proveedor (cambiar a FMP/EODHD es un archivo) |
| El sheet es una hoja que mantiene una persona: columnas cambian | Medio | Mapeo configurable + validación + warnings claros |
| Fondos sin precio público | Medio | Override manual semanal o fase 4 (PDF); el run degrada informando cobertura |
| Zona horaria del cron (UTC) desfasa el corte semanal | Medio | `asOf` explícito y `timezone` en el cron; el corte se calcula en fecha local configurada |
| Cartera confidencial en logs/artefactos | Alto | `.gitignore`, logs redactados por defecto, scopes de solo lectura |
| Dependencia de credenciales de una sola persona | Medio | Service account dedicada al proyecto + secreto en GH Actions |

---

## 12. Qué está implementado hoy (este commit) vs. pendiente

**Implementado y ejecutable** (vertical slice verificado con `pnpm verify`: 27 tests, y un run real contra Yahoo con `SAN.MC` e `IWDA.AS`):

- Monorepo, contratos zod, ingesta CSV/fixture con mapeo de columnas, proveedor Yahoo + fixtures + cache, análisis completo (retornos, contribución, desgloses, concentración, cobertura), render JSON/MD/HTML, manifest, CLI, workflow de cron.

**Pendiente de fase 2+:** lectura real de Google Sheets (código listo, sin credencial probada), extractor de fichas PDF, envío de correo, resumen con LLM.
