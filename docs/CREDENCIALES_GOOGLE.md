# Cómo conectar la hoja de Google (paso a paso)

Objetivo: que el pipeline pueda **leer** tu hoja sin que nadie copie nada a mano. Se hace una sola vez y dura.

Tiempo estimado: 15 minutos. Necesitas: cuenta de Google con permiso de **edición** sobre la hoja y acceso a <https://console.cloud.google.com>.

Al final tendrás dos datos: **el ID de la hoja** y **un archivo JSON de credenciales**.

---

## Paso 1 — Crear el proyecto en Google Cloud

1. Entra a <https://console.cloud.google.com> con la misma cuenta que usa el Drive de la hoja.
2. Arriba a la izquierda, en el selector de proyecto → **New project**.
3. Nombre: `newsletter-financiero` (o el que quieras). Ubicación: la de tu organización o "No organization".
4. **Create** y espera unos segundos. Verifica que el selector muestre ese proyecto antes de seguir.

## Paso 2 — Habilitar la API de Google Sheets

1. Menú → **APIs & Services** → **Library**.
2. Busca `Google Sheets API` → **Enable**.
   Atajo: <https://console.cloud.google.com/apis/library/sheets.googleapis.com>
3. (No hace falta habilitar Drive API para leer una hoja por ID.)

## Paso 3 — Crear la cuenta de servicio

Es la "identidad robot" con la que leerá el pipeline. No es un usuario: no tiene contraseña.

1. Menú → **IAM & Admin** → **Service Accounts** → **Create service account**.
2. Nombre: `newsletter-reader`. Descripción: "Lectura del portafolio semanal".
3. **Create and continue**. En *Grant this service account access to project* **no asignes ningún rol** (con la API habilitada y el permiso en el Drive es suficiente; menos permisos, mejor).
4. **Continue** → **Done**.

## Paso 4 — Descargar la clave JSON

1. En la lista de cuentas de servicio, abre `newsletter-reader`.
2. Pestaña **Keys** → **Add key** → **Create new key** → **JSON** → **Create**.
3. Se descarga un archivo tipo `newsletter-financiero-1234abcd.json`.
4. Guárdalo **fuera del repositorio**, por ejemplo:

```cmd
mkdir C:\Users\cguti\secrets
move "%USERPROFILE%\Downloads\newsletter-financiero-*.json" C:\Users\cguti\secrets\newsletter-sa.json
```

> Esa clave da acceso de lectura a lo que compartas con la cuenta. Nunca al repo, nunca a un chat. Si se filtra: **Keys → Delete** y crear otra.

5. Copia el correo de la cuenta de servicio, que aparece en la lista de Service Accounts. Tiene esta forma:

```
newsletter-reader@newsletter-financiero.iam.gserviceaccount.com
```

## Paso 5 — Compartir la hoja con la cuenta de servicio

1. Abre la hoja en Google Sheets → botón **Compartir**.
2. Pega el correo del paso anterior.
3. Permiso: **Lector** (no hace falta más). Desmarca "Notificar".
4. **Enviar**.

Si la hoja vive en una **unidad compartida de Drive**, además hay que agregar la cuenta de servicio como miembro de la unidad (o compartir la carpeta que la contiene) con el mismo permiso, o la API devolverá 404.

## Paso 6 — Obtener el ID y el rango

De la URL de la hoja:

```
https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz_1234567890/edit#gid=0
                                       └──────────── ID de la hoja ────────────┘
```

El **rango** es `NombreDeLaPestaña!A1:K300`, con el nombre exacto de la pestaña (si tiene espacios, se escribe igual dentro de las comillas del comando). Ejemplo: `Cartera!A1:K300`.

## Paso 7 — Probar en local

```cmd
set GOOGLE_APPLICATION_CREDENTIALS=C:\Users\cguti\secrets\newsletter-sa.json
set NEWSLETTER_SHEET_ID=1AbCdEfGhIjKlMnOpQrStUvWxYz_1234567890

pnpm newsletter -- --source gsheets --range "Cartera!A1:K300" --as-of 2026-12-10
```

Si funciona verás `[newsletter] estado: ok` y los artefactos en `runs\2026-12-10\`.
Si la hoja no sigue la plantilla, primero léela con `--source gsheets` y revisa los avisos de columnas.

## Paso 8 — Dejarlo corriendo en GitHub Actions

El workflow ya está en `.github/workflows/weekly-newsletter.yml` (lunes 11:07 UTC = 06:07 Bogotá).

1. Sube el repo a GitHub (rama `main`; el cron **solo corre desde la rama por defecto**).
2. Repo → **Settings** → **Secrets and variables** → **Actions**:
   - **Secrets** → `New repository secret`:
     - Nombre: `GOOGLE_SERVICE_ACCOUNT_JSON`
     - Valor: el **contenido completo** del JSON del paso 4 (abre el archivo con el Bloc de notas y pega todo).
   - **Variables** → `New repository variable`:
     - `NEWSLETTER_SHEET_ID` = el ID del paso 6
     - `NEWSLETTER_SHEET_RANGE` = `Cartera!A1:K300`
3. Pestaña **Actions** → `newsletter-semanal` → **Run workflow** para probar sin esperar al lunes.
4. Los artefactos quedan descargables en la ejecución (90 días).

Opcional: si quieres que el resultado quede versionado, añade un paso que haga commit de `runs/<fecha>/newsletter.md` a una rama `runs` — pero recuerda que el JSON contiene valores de la cartera.

## Problemas típicos

| Mensaje | Causa | Solución |
|---|---|---|
| `403 PERMISSION_DENIED` / `The caller does not have permission` | la hoja no está compartida con la cuenta de servicio, o compartiste con otra cuenta | repetir paso 5 con el correo exacto |
| `400 Unable to parse range` | nombre de pestaña mal escrito o rango sin pestaña | usar `Pestaña!A1:K300`, con el nombre literal |
| `404 Requested entity was not found` | ID incorrecto, o la API no está habilitada en ese proyecto | revisar paso 2 y 6 |
| `invalid_grant` / `Invalid JWT` | reloj del equipo desajustado, o el JSON está incompleto | sincronizar hora; volver a descargar la clave |
| `Faltan credenciales: define GOOGLE_APPLICATION_CREDENTIALS…` | la variable no está en la sesión de esa consola | `set` en la misma ventana donde corres `pnpm` |
| Funciona en local y falla en Actions | falta el secret o el JSON se pegó con comillas/saltos | rehacer el secret, pegar el JSON crudo |

## Referencias oficiales

- Autorización de la API de Sheets: <https://developers.google.com/workspace/sheets/api/guides/authorizing>
- Cuentas de servicio: <https://cloud.google.com/iam/docs/service-account-overview>
- Límites de uso: <https://developers.google.com/workspace/sheets/api/limits>
