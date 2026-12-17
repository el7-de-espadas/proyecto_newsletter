# AGENTS.md — convenciones para quien trabaje en este repo

## Comandos

```cmd
pnpm install
pnpm typecheck                 :: tsc --noEmit sobre todo el monorepo
pnpm test                      :: vitest run
pnpm verify                    :: typecheck + tests (siempre antes de decir "hecho")
pnpm demo                      :: run completo con fixtures, sin red ni credenciales
pnpm newsletter -- --help
```

## Mapa

- `packages/domain/src/schema.ts` — **la fuente de verdad de los contratos** (zod). Cambiar un campo aquí obliga a actualizar `docs/CONTRATO_DATOS.md` y subir `SCHEMA_VERSION` si es incompatible.
- `packages/ingest/src/normalize.ts` — mapeo de columnas y descartes. Los alias viven en `FALLBACK_ALIASES`.
- `packages/marketdata/src/resolver.ts` — cadena de precios, FX y calidad. Un proveedor nuevo entra aquí como `QuoteProvider` y se registra en `buildProviders` (`packages/pipeline/src/run.ts`).
- `packages/analysis/src/analyze.ts` — retornos y contribución. Si se cambia la fórmula, actualizar `METHODOLOGY` en `packages/report/src/json.ts` y el doc.
- `config/newsletter.config.json` — mapeo de columnas, orden de proveedores, umbrales.

## Reglas

1. Nunca rellenar precios faltantes (ni planos, ni 0, ni interpolados). `unresolved` + cobertura es la respuesta correcta.
2. Nada de credenciales en el repo ni en logs. `GOOGLE_APPLICATION_CREDENTIALS` / `GOOGLE_SERVICE_ACCOUNT_JSON` por entorno.
3. Los logs del CLI no imprimen cantidades ni valores de la cartera.
4. Dependencias nuevas: justificar en el PR; el paquete debe declarar sus propias dependencias (pnpm estricto).
5. Todo cambio de comportamiento necesita un test en el paquete correspondiente.
