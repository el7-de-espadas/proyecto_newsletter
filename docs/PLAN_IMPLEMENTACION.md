# Plan de implementación — Newsletter financiero semanal

> v0.1 · 2026-12-11 · **requiere tu aprobación** para pasar de la fase 1 a la 2.

## Definición de "terminado" (global)

Un run semanal, sin intervención manual, deja en `runs/<fecha>/` los cuatro artefactos (`newsletter.json`, `.md`, `.html`, `manifest.json`), con:

- ≥ 95 % del valor de mercado con precio resuelto,
- cero posiciones con retorno inventado,
- cada número trazable a una fuente declarada,
- exit code 0 si es `ok` o `degraded`, distinto de 0 si es `failed`.

---

## Fase 0 — Andamiaje (✅ hecha en este commit)

| Entregable | Estado |
|---|---|
| Monorepo pnpm + TypeScript + vitest, `tsc --noEmit` limpio | ✅ |
| Contratos zod (`PortfolioSnapshot`, `ResolvedQuote`, `PeriodAnalysis`, `RunManifest`) | ✅ |
| `docs/ARQUITECTURA.md`, `docs/CONTRATO_DATOS.md`, `docs/OPERACION.md`, ADRs | ✅ |
| Vertical slice ejecutable con fixture (sin red, sin credenciales) | ✅ |
| Pruebas unitarias de ingesta, análisis y render | ✅ |

**Criterio de aceptación:** `pnpm verify` pasa (typecheck + tests + run de ejemplo).
**Verificado el 2026-12-11:** `tsc --noEmit` limpio, 27 tests en verde, run con fixtures (`status: ok`, cobertura 100 %) y run real contra Yahoo (`SAN.MC`, `IWDA.AS` con precios de cierre reales).

---

## Estado al 2026-12-11 (segunda iteración)

Aprobado el enfoque y adelantadas partes de las fases 1, 2, 3 y 3b:

| Pieza | Estado |
|---|---|
| Plantilla de hoja + mapeo configurable (acciones, ETFs, fondos por ISIN, bonos, liquidez) | ✅ `docs/PLANTILLA_SHEET.md` |
| Guía de credenciales de Google paso a paso | ✅ `docs/CREDENCIALES_GOOGLE.md` |
| Moneda base USD + presentación en COP con FX por fecha | ✅ `display.currencies` |
| Look-through de ETFs/fondos (Yahoo `topHoldings` + composición manual) | ✅ `lookThrough` |
| Lectura real de Google Sheets | ⏳ pendiente de tus credenciales |
| Bonos por ISIN con precio automático | ⏳ sin fuente pública: override manual o ficha enlazada |
| **Columna `link` + descarga y parseo de fichas (PDF/HTML/XLSX)** | ✅ `packages/documents`, `documents` en config |
| **Entrada Excel `.xlsx`** (`--source xlsx`) | ✅ `XlsxFileSource` |
| **Historial local de VL** para retorno con fichas semanales | ✅ `navHistoryPath` + `navHistorySeedPaths` |

### Refactor pendiente tras el cambio de `link`

| # | Punto | Por qué importa | Propuesta |
|---|---|---|---|
| R1 | **Persistencia del historial de VL en CI** | En GitHub Actions el runner es efímero: sin persistir `nav-history.json` cada run arranca solo con la semilla y los fondos quedan sin retorno | Decidir: commit a rama `state`, artefacto cacheado (`actions/cache`, ojo a la expiración de 7 días) o `overrides` semanales |
| R2 | **Adaptadores de ficha por emisor** | El parser genérico cubre tablas simples; PDFs reales suelen traer dos columnas o tablas partidas | Registro `host → extractor` + `extractTextItems` (unpdf) para reconstruir tablas por coordenadas; guardar el texto extraído en el `documents[].notes` o en caché para depurar |
| R3 | **URL de ficha que cambia cada mes** | Si el link apunta a un PDF con fecha en la URL, hay que actualizarlo a mano cada mes | Soportar `link` a la *página* de documentos y resolver el último PDF, o plantilla con `{mes}` |
| R4 | **Lista blanca de dominios** | Hoy se bloquean IPs privadas; falta limitar a dominios conocidos si el sheet lo edita más gente | `documents.allowedHosts` en config (opcional) |
| R5 | **`.xls` antiguo** | `exceljs` solo lee `.xlsx/.xlsm` | Pedir exportación `.xlsx` o añadir lector `.xls` si aparece |
| R6 | **`documents[]` en el manifest** | El manifest no resume cuántas fichas ok/error | Añadir `documents: { parsed, failed }` |
| R7 | **Limpiar alias `csvPath`** | Quedó `csvPath` como alias de `filePath` | Eliminar en la próxima limpieza |

## Fase 1 — Datos reales del portafolio (2–3 días)

1. `GoogleSheetSource` real: service account, scope `spreadsheets.readonly`, lectura por rango A1, reintentos.
2. Ajustar `sheet.columns` al **encabezado real** de tu hoja (necesito verlo: nombres de columna y una fila de ejemplo anonimizada).
3. Validación de datos con reporte de filas descartadas y motivo.
4. Documentar en `OPERACION.md` el alta de credenciales (Google Cloud → API Sheets → service account → compartir hoja con el correo de la SA).

**Bloqueadores externos:** ID/URL de la hoja, JSON de service account. La plantilla ya está definida (`fixtures/plantilla-cartera.csv`), solo hay que adaptar la hoja a esas columnas o ajustar `sheet.columns`.
**Aceptación:** `pnpm newsletter run --source gsheets --sheet <id>` produce snapshot con el 100 % de las filas válidas y warnings explicables.

---

## Fase 2 — Precios de subyacentes y cobertura (3–4 días)

1. Mapeo ticker→símbolo de proveedor (`config/symbol-map.json`), porque tu sheet probablemente use nombres, no símbolos Yahoo.
2. Proveedor Yahoo con ventana configurable y ajuste por split/dividendo (usar `adjclose`).
3. Segundo proveedor para contraste (FMP / EODHD / Twelve Data — requieren API key; se decide contigo).
4. Cache con TTL + `--refresh` para forzar.
5. Reporte de cobertura por posición y global; umbral configurable.

**Aceptación:** ≥ 95 % del valor de mercado con precio para una ventana semanal, y las que falten listadas con motivo.

---

## Fase 3 — Análisis y narrativa estructurada (2–3 días)

1. Contribución a la rentabilidad validada contra un cálculo manual en una hoja de control.
2. Desgloses: clase de activo, sector, país, moneda, top-10 posiciones, HHI.
3. Series del periodo para sparklines (opcional en MD/HTML).
4. Sección `highlights` en el JSON: 3–5 hechos del periodo generados por reglas (mayor aporte, mayor detractor, cambio de concentración, posiciones sin dato).

**Aceptación:** los números del JSON cuadran con el control manual; `highlights` no afirma nada que no esté en los datos.

---

## Fase 3b — Look-through de los subyacentes de los fondos/ETFs (3–5 días, condicionada)

Hoy el desglose es **por posición** (lo que dice el sheet). Si "cómo está configurado el portafolio en subyacentes" significa **qué acciones hay dentro de cada ETF/fondo** (por ejemplo, qué peso real tiene Apple sumando todos los vehículos), eso necesita una fuente de composición:

1. `HoldingsProvider` por ISIN/ticker (proveedor de composición o fichero cargado a mano).
2. Consolidación: peso efectivo del subyacente = Σ (peso del vehículo × peso del subyacente dentro del vehículo).
3. Advertencia de doble contabilidad y de fechas de composición distintas entre vehículos.

**Decisión pendiente contigo:** si el newsletter debe llegar a este nivel o basta el desglose por posición + sector/país del vehículo.

## Fase 4 — Fichas de fondos en PDF (3–5 días, condicionada)

1. `FactsheetProvider`: descarga la ficha por ISIN desde la URL configurada por fondo, extrae VL (valor liquidativo) y fecha.
2. Parseo con `pdfjs-dist`/`unpdf`; validación de que el VL extraído está en rango razonable vs. último conocido; si no, `unresolved`.
3. Alternativa más barata: cargar el VL a mano en `config/overrides.json` cada semana (30 s por fondo). **Recomendación: empezar por el override y solo automatizar si hay ≥ 5 fondos.**

**Aceptación:** ficha parseada con fecha y VL correctos en 3 fondos reales, o decisión documentada de quedarse en overrides.

---

## Fase 5 — Programación y entrega (1–2 días)

1. GitHub Actions: `cron: "0 11 * * 1"` con `timezone: America/Bogota` (soporta IANA; el mínimo de intervalo es 5 min; solo corre en la rama por defecto y en repos públicos se desactiva tras 60 días sin actividad — ver `docs/OPERACION.md`).
2. Alternativa sin GH: Programador de tareas de Windows o contenedor con `supercronic`.
3. Publicación: artefacto de Actions / commit a rama `runs` / envío por correo (SMTP o proveedor transaccional).
4. Alertas al fallar (correo o Slack).

**Aceptación:** dos ejecuciones semanales seguidas sin intervención, con artefacto publicado y fallo notificado.

---

## Fase 6 — Redacción y envío (opcional, 3–5 días)

- Plantilla de newsletter + LLM que consume **solo** `newsletter.json` (sin buscar datos por su cuenta), con revisión humana antes de enviar.
- Envío por proveedor transaccional, lista de suscriptores, baja.

---

## Estimación global

| Fase | Días hábiles | Depende de |
|---|---|---|
| 0 (hecha) | 0 | — |
| 1 | 2–3 | credenciales + hoja de ejemplo |
| 2 | 3–4 | decisión de proveedor de pago/gratuito |
| 3 | 2–3 | — |
| 4 | 3–5 (opcional) | fichas reales |
| 5 | 1–2 | repositorio y destino de publicación |
| 6 | 3–5 (opcional) | — |

Camino mínimo a producción: **fases 1 + 2 + 5 ≈ 1.5 semanas**. Sin ellas no hay newsletter confiable.

---

## Riesgos del plan

- **El sheet es la fragilidad central.** Si lo mantiene una persona y cambia de estructura, cada cambio será una tarea. Mitigación: mapeo configurable + validación que diga exactamente qué columna falta.
- **Yahoo no es oficial.** Si se cae, el newsletter sale incompleto. Mitigación: segundo proveedor en fase 2.
- **Fondos por ISIN.** Sin ficha ni API, no hay precio: decidir en fase 4 si se automatiza o se mantiene override.

---

## Decisiones que necesito de ti para arrancar fase 1

1. ¿Origen del portafolio: Google Sheets API (service account), CSV exportado a mano, o ambos?
2. Encabezados reales de la hoja + una fila de ejemplo anonimizada.
3. ¿Qué instrumentos: acciones/ETFs US, fondos ES/EU por ISIN, cripto, bonos, liquidez? ¿En qué moneda está el valor de mercado?
4. ¿Moneda base del newsletter y dónde corre el cron (GitHub Actions / servidor Windows / contenedor)?
5. ¿La salida se publica internamente o a clientes? Define si el HTML debe ser "listo para enviar" o solo insumo.
