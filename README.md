# Newsletter financiero semanal

Pipeline que lee el portafolio desde un Google Sheet, resuelve el precio de cada subyacente y genera **insumos estructurados** (`json`, `md`, `html` + `manifest`) para redactar el newsletter semanal.

- **Moneda base USD**, con publicación adicional en **COP** (tipo de cambio de cada fecha).
- **Look-through**: descompone ETFs y fondos en sus subyacentes y consolida el peso efectivo de cada uno.
- **Ficha técnica enlazada (`link`)**: descarga la ficha (PDF/HTML/XLSX) de cada fondo/bono, extrae VL y composición, y deja constancia en `documents[]`.
- **Nunca inventa precios**: falta un dato → `unresolved`, baja la cobertura y el run se marca `degraded`.

Estado: fases 0–3 ejecutables y verificadas; fase 1 (lectura real del sheet) esperando credenciales. Plan y arquitectura en `docs/`.

## Arranque rápido

```cmd
pnpm install
pnpm verify                                     :: typecheck + tests
pnpm demo                                       :: run completo sin red ni credenciales
pnpm check:sources -- AAPL IWDA.AS              :: ¿qué símbolos resuelven?
pnpm check:composition -- IWDA.AS               :: ¿Yahoo publica la cartera del ETF?
```

Artefactos en `runs\2026-12-10\`:

- `newsletter.json` — insumo estructurado (contrato en `docs/CONTRATO_DATOS.md`)
- `newsletter.md` — para redactar/pegar
- `newsletter.html` — presentable
- `manifest.json` — estado, cobertura, fuentes, avisos

## Estructura

```
packages/
  domain/       esquemas zod, números, fechas, errores
  ingest/       Google Sheets / CSV -> PortfolioSnapshot canónico
  marketdata/   proveedores de precios, FX, composición de ETFs/fondos, cache
  documents/    descarga y parseo de fichas (PDF/HTML/XLSX), historial de VL
  analysis/     retornos, contribución, desgloses, concentración, look-through
  report/       newsletter.json / .md / .html
  pipeline/     orquestación + manifest
apps/
  cli/          `pnpm newsletter -- ...`
  worker/       entrada del cron (todo por variables de entorno)
config/         mapeo de columnas, símbolos, overrides
fixtures/       cartera y precios de ejemplo (sin red, sin credenciales)
docs/           arquitectura, plan, contrato de datos, operación
.github/        workflow semanal
```

## Documentación

| Documento | Para qué |
|---|---|
| [`docs/CREDENCIALES_GOOGLE.md`](docs/CREDENCIALES_GOOGLE.md) | conectar la hoja: paso a paso y errores típicos |
| [`docs/PLANTILLA_SHEET.md`](docs/PLANTILLA_SHEET.md) | columnas que entiende el pipeline (acciones, ETFs, fondos, bonos, liquidez) |
| [`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md) | componentes, decisiones (ADRs), flujo del run, riesgos |
| [`docs/PLAN_IMPLEMENTACION.md`](docs/PLAN_IMPLEMENTACION.md) | fases, criterios de aceptación, qué falta |
| [`docs/CONTRATO_DATOS.md`](docs/CONTRATO_DATOS.md) | columnas del sheet y esquema del JSON de salida |
| [`docs/OPERACION.md`](docs/OPERACION.md) | credenciales, cron, diagnóstico |

## Reglas del proyecto

1. **No se inventan precios.** Si un subyacente no se resuelve, se publica en `unresolved` y baja la cobertura.
2. **Todo dato declara su fuente** (`source`) y su calidad (`quality`).
3. **Un dato faltante degrada el run, no lo revienta** (exit 0 con `status: degraded`).
4. Los artefactos de `runs/` y los overrides con precios **no se versionan**: contienen la cartera.
