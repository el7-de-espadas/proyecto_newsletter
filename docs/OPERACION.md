# Operación

## 1. Requisitos

- Node.js ≥ 22 (probado con **24.14.1**) y **pnpm 11**.
- Sin Python, sin Docker obligatorio.

```cmd
pnpm install
pnpm verify          :: typecheck + tests
pnpm newsletter -- --source fixtures --as-of 2026-12-10
```

Salida en `runs\<fecha>\{newsletter.json, newsletter.md, newsletter.html, manifest.json}`.

## 2. Modos de origen del portafolio

| Modo | Comando | Requiere |
|---|---|---|
| Fixture local (demo/tests) | `--source fixtures` | nada |
| CSV exportado del sheet | `--source csv --file ruta\cartera.csv` | el archivo |
| Excel exportado del sheet | `--source xlsx --file ruta\cartera.xlsx [--sheet-name Cartera]` | el archivo |
| Google Sheets | `--source gsheets --sheet <ID> --range "Cartera!A1:K200"` | credenciales |

Si quieres precios de mercado reales sin credenciales, usa `config/newsletter.config.yahoo.json`
(orden de proveedores `overrides` → `yahoo`, sin fixtures):

```cmd
pnpm newsletter -- --config config/newsletter.config.yahoo.json --source csv --file fixtures/plantilla-cartera.csv --as-of 2026-12-10
```

## 2.1 Moneda de presentación y look-through

`config/newsletter.config.json`:

```jsonc
"display": { "currencies": ["COP"] },          // se publica el equivalente en COP; el cálculo sigue en USD
"lookThrough": {
  "enabled": true,
  "maxRows": 15,
  "manualPath": "config/composiciones.json",    // manda sobre la fuente externa
  "useYahoo": true,                             // ETFs cubiertos por Yahoo
  "minVehicleWeightPct": 0.5                    // ignora vehículos muy pequeños al descomponer
}
```

## 2.2 Fichas técnicas (`link`) e historial de VL

```jsonc
"documents": {
  "enabled": true,
  "cacheDir": "runs/.cache/documents",
  "cacheTtlHours": 168,                 // 7 días
  "timeoutMs": 20000,
  "maxBytes": 15000000,
  "allowLocalFiles": false,             // true solo en demo/tests
  "navHistoryPath": "runs/.cache/nav-history.json",
  "navHistorySeedPaths": ["config/nav-history-seed.json"]  // VL iniciales (opcional)
}
```

- Cada posición con `link` se descarga una vez por run; el resultado queda en `newsletter.json → documents[]`.
- **En CI el runner es efímero**: `nav-history.json` y la cache se pierden entre runs salvo que se persistan
  (pendiente R1 en `docs/PLAN_IMPLEMENTACION.md`). Mientras tanto, la primera semana de cada fondo se siembra con
  `navHistorySeedPaths` o con `config/overrides.json`.

## 3. Credenciales de Google Sheets (una sola vez)

Guía detallada, clic por clic y con la solución de los errores típicos: **`docs/CREDENCIALES_GOOGLE.md`**.

Resumen:

1. Google Cloud Console → crear proyecto → habilitar **Google Sheets API**.
2. Crear **cuenta de servicio** → clave JSON → guardarla fuera del repo.
3. Compartir la hoja con el correo de la cuenta de servicio (`...@...iam.gserviceaccount.com`) con permiso **Lector**.
4. Configurar el entorno, sin pegar el JSON en el repo:

```cmd
set GOOGLE_APPLICATION_CREDENTIALS=C:\ruta\segura\service-account.json
set NEWSLETTER_SHEET_ID=1AbCdEf...
```

En CI se usa `GOOGLE_SERVICE_ACCOUNT_JSON` (el JSON completo como secreto).

Scope usado: solo lectura de hojas (`spreadsheets.readonly`). Referencia: <https://developers.google.com/workspace/sheets/api/guides/authorizing>

## 4. Programación semanal

### 4.1 GitHub Actions (recomendado)

`.github/workflows/weekly-newsletter.yml`, `cron: "7 11 * * 1"` con `timezone: "America/Bogota"` (lunes 06:07 hora de Bogotá).

Límites reales de la plataforma (verificados en la documentación oficial, 2026-03-10):

- El intervalo mínimo es **5 minutos**; el cron usa sintaxis POSIX y por defecto **UTC** (se puede fijar zona IANA).
- El workflow **solo corre desde la rama por defecto**.
- En repos **públicos** se desactiva automáticamente tras **60 días sin actividad**.
- Hay retrasos en horas punta (inicio de cada hora); conviene un minuto no redondeado.

Fuente: <https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule>

### 4.2 Windows (Programador de tareas)

```cmd
schtasks /Create /TN "NewsletterSemanal" /SC WEEKLY /D MON /ST 06:00 ^
  /TR "cmd /c cd /d C:\Users\cguti\Documents\proyecto_newsletter && pnpm newsletter -- --source gsheets --sheet <ID> >> runs\cron.log 2>&1"
```

### 4.3 Contenedor

`docker run --rm -e GOOGLE_SERVICE_ACCOUNT_JSON -v %cd%\runs:/app/runs <imagen> pnpm newsletter -- --source gsheets --sheet <ID>` con `supercronic` si se quiere cron dentro del contenedor.

## 5. Diagnóstico

| Síntoma | Causa probable | Acción |
|---|---|---|
| `status: failed`, «no se pudo leer la hoja» | hoja no compartida con la cuenta de servicio, ID o rango mal | revisar `--range` y permisos |
| `coveragePct` bajo | tickers no mapeados a símbolo del proveedor | añadir a `config/symbol-map.json` o `config/overrides.json` |
| `AAPL: sin dato en la fecha exacta` | mercado cerrado / festivo | warning esperado, no es error |
| Yahoo devuelve 429 | límite de peticiones | subir `providers.cacheTtlHours`, bajar concurrencia |
| Yahoo devuelve 404 para un fondo | se pasó un ISIN como símbolo; Yahoo no resuelve ISIN | poner el `link` de la ficha en el sheet (o `config/overrides.json`) |
| `documents[].status = "error"` | link roto, 404/403, PDF escaneado sin texto o `allowLocalFiles=false` | revisar la URL y el mensaje en `notes` |
| `documents[].status = "fetched-not-parsed"` | descargó pero el parser no encontró VL ni tabla | el PDF tendrá otro layout → ver R2 (adaptadores por emisor) |
| Fondo sin retorno la primera semana | la ficha solo trae el VL de hoy y no hay VL anterior | sembrar `navHistorySeedPaths` o usar `overrides` |
| `lookThrough.decompositionPct` bajo | el fondo no tiene composición (ni manual ni en Yahoo) | añadir la entrada en `config/composiciones.json` |
| `display` vacío o sin COP | no hubo tipo de cambio `USDCOP=X` para la ventana | revisar el aviso del run y reintentar con `--refresh` |
| Columnas faltantes | el sheet cambió de encabezados | actualizar `sheet.columns` (ver `docs/PLANTILLA_SHEET.md`) |

## 5.1 Comprobar qué símbolos resuelven

Antes de tocar el sheet, con una llamada por símbolo:

```cmd
pnpm check:sources -- AAPL IWDA.AS SAN.MC ES0113900J37
```

Salida esperada: `AAPL: 22 puntos · 2026-11-11 (355.35) -> 2026-12-11 (338.77) · USD · high`.
Un ISIN devuelve `HTTP 404`: eso no es un fallo del pipeline, es el límite de la fuente.

Para saber si un ETF puede descomponerse en subyacentes:

```cmd
pnpm check:composition -- IWDA.AS
```

Devuelve las líneas de composición y el `%` que cubren (el resto se agrupa aparte).

## 6. Costos y dependencias externas

- Google Sheets API: cuota gratuita por proyecto; ver límites vigentes en <https://developers.google.com/workspace/sheets/api/limits>.
- Yahoo Finance: endpoint **no oficial** y sin contrato de servicio; si se vuelve crítico, contratar proveedor con SLA (FMP/EODHD/Twelve Data) y añadirlo como `QuoteProvider`.

## 7. Datos sensibles

`runs/`, `.env`, `*.service-account.json` y `config/overrides.json` están en `.gitignore`: el newsletter contiene cantidades y valores de la cartera. Publicar solo lo que se decida publicar.
