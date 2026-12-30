# Migración a Google Sheets + GitHub Pages (sin Render ni Supabase)

## Qué se hizo y qué queda

| Parte hoy (Render/Supabase) | Parte nueva |
|---|---|
| Sitio Flask en Render (gratis: se duerme y tarda en despertar) | **Portal público estático en GitHub Pages** (`docs/`): rápido, gratis, no se duerme |
| Base PostgreSQL en Supabase (gratis: se pausa cada semana) | **Google Sheets en el Drive del Centro** (solo sede lo edita) |
| Fotos/PDF en Supabase Storage | Archivos dentro de `docs/` en el mismo repo (se copian al generar) |
| Login de cobradores/admin, cobro rápido online | **Se deja de usar**: la gestión se hace editando el Sheet con la cuenta de Google de sede |
| WhatsApp automático (cron + Cloud API) | **Se deja de usar** (decisión del Centro) |

> Importante: Drive **no** puede correr un sitio Python/Flask. Drive guarda los
> archivos/Sheet; el sitio público vive en GitHub Pages y lee `docs/datos.json`.

El código Flask (`app.py`, `routes/`, `templates/`) **no se borró**: queda como
respaldo durante la transición. Cuando el nuevo portal esté probado, recién ahí
se decide apagar Render/Supabase.

## Archivos creados

- `exportar_supabase_a_excel.py` — baja la base a Excel (1 pestaña por tabla).
- `generar_datos_publicos.py` — desde la base **o desde el Excel del Sheet** genera
  `docs/datos.json` **sanitizado**: sin DNI en claro (solo hash SHA-256), sin
  teléfonos, emails, direcciones, montos ni números de recibo. La consulta web
  solo muestra *al día / debe* y los últimos 5 períodos pagos.
- `docs/index.html` + `docs/js/portal.js` + `docs/css/` — portal público
  (cumpleaños de hoy/mes sin teléfonos, novedades, consulta de cuotas,
  documentos, galería, comisión directiva).
- `exportacion/centro_gestion_PRIVADO.xlsx` — **local, no va a GitHub** (está en
  `.gitignore`). Es el archivo a subir al Drive.
- `exportacion/respaldo_completo_PRIVADO.xlsx` — respaldo total (incluye hashes
  de claves). Guardarlo offline; **no** subirlo al Drive compartido.

Estado al exportar (13/12/2026): socios 114, cobro_cuotas 943,
movimientos_caja 1003, novedades 5 (1 activa), archivos_portal 8,
comision_directiva 11, cobradores 7.

## Puesta en marcha (una sola vez)

### 1. Subir la gestión a Google Drive/Sheets
1. Crear (idealmente) una cuenta de Google del Centro y una carpeta en Drive
   llamada por ej. `Centro de Jubilados - Gestión`.
2. Subir `exportacion/centro_gestion_PRIVADO.xlsx`.
3. Click derecho → **Abrir con → Hojas de cálculo de Google**.
   > **Si no aparece el menú Extensiones:** el archivo sigue siendo `.xlsx`.
   > En la planilla abierta: **Archivo → Guardar como → documento de Hojas de
   > cálculo**. Eso crea la copia nativa de Google (con menú Extensiones) y es
   > la que se usa de ahí en más; la `.xlsx` original se puede borrar del Drive
   > para no confundirse. Guardar una copia mensual en `.xlsx` sigue siendo
   > solo para respaldo/descarga.
4. Compartir **solo** con las cuentas de sede (Editor). **Nunca** activar
   "Cualquiera con el enlace": esa planilla tiene DNI, teléfonos y direcciones.

### 2. Activar GitHub Pages
En GitHub: repo → **Settings → Pages → Build and deployment**:
`Deploy from a branch`, rama `main`, carpeta **`/docs`**.
La URL pública será `https://ananievesrodriguez-design.github.io/gestion_centro_jubilados/`
(esperar 1–2 minutos tras el primer push de `docs/`).

### 3. Probar antes de apagar lo viejo
Comparar el portal nuevo con el de Render: novedades, cumpleaños del día/mes,
documentos, fotos, comisión y una consulta de socio conocida
(al día / debe). Recién después apagar Render y dejar **pausado** Supabase
(no borrar el proyecto hasta tener 2–3 meses de respaldo en Sheets).

## Uso diario (sede)

Todo se carga en el Google Sheet. Cada pestaña es una tabla:

- **socios**: alta/edición de socios (no borrar filas con cobros: cambiar `estado` a `Baja`).
- **cobro_cuotas**: un cobro por fila (`socio_id`, `fecha_cobro`, `periodo`, `mes`,
  `anio`, `monto`, `metodo_pago`, `estado` = PAGADO). La matriz/morosidad de la app
  vieja se reemplaza por filtros y tablas dinámicas de Sheets.
- **movimientos_caja**: ingresos/egresos de caja.
- **novedades**: título, contenido, `activa=TRUE` para publicar. La imagen va
  como URL pública (Drive Público/Storage) o archivo en `docs/img/novedades/`.
- **archivos_portal**: `tipo` = estatuto / memoria_balance / foto, con su URL o archivo.
- **comision_directiva**, **configuracion_cuotas**: cargos y valores de cuota.

**Después de cargar cambios, actualizar la web** (2 minutos, en la PC de sede):

1. En Google Sheets: **Archivo → Descargar → Microsoft Excel (.xlsx)**.
   Guardarlo como `exportacion/centro_gestion_PRIVADO.xlsx`.
2. Doble clic a `2_actualizar_web.bat` (genera `docs/datos.json` y copia imágenes).
3. Subir a GitHub: `git add docs` → commit (ej. "Actualizar portal desde Sheets")
   → `git push`. GitHub Pages se actualiza solo.

> Para el primer paso de esta migración se puede regenerar directo desde la
> base vieja con `1_exportar_desde_supabase.bat` (necesita el `.env` y que
> Supabase esté despierto).

## Administración desde el celular (`admin.html`)

Formulario móvil simple en `docs/admin.html` (enlace "Administración (sede)" en el pie del portal):
carga cuotas (busca el socio, fecha, período, monto, método) e ingresos/egresos
sin tocar el Sheet a mano. Escribe directo en el Google Sheet mediante un
mini-servidor gratuito de Google (Apps Script), porque GitHub Pages no ejecuta
Python ni código de servidor.

Puesta en marcha (una sola vez, con la cuenta dueña del Sheet):

1. En el Sheet: **Extensiones → Apps Script**, borrar lo que haya y pegar
   `apps_script/Codigo.gs` completo.
2. Cambiar `CLAVE_ADMIN` por una clave larga (la misma que se escribe en el
   formulario del celular; tildar "Recordar" para no tipearla cada vez) y
   completar `ID_PLANILLA` con el código de la URL de la planilla de gestión
   (entre `/d/` y `/edit`): así el script escribe siempre ahí, aunque el
   proyecto se haya creado desde otra hoja. Verificación: abrir la URL
   `/exec?diag=1` debe mostrar el nombre de la planilla y sus pestañas.
3. **Implementar → Nueva implementación → Aplicación web**: Ejecutar como
   *Yo*, Acceso *Cualquiera* → Implementar → autorizar → copiar la URL `/exec`.
4. Pegar esa URL en `docs/js/admin.js` (`CONFIG.endpoint`), commit y `git push`.
5. Probar una carga y verificar que la fila aparezca en `cobro_cuotas` /
   `movimientos_caja`. Cada cuota también genera su movimiento de Ingreso en caja
   (como hacía la app original).

Seguridad: es una cerradura simple para uso en el campo (la URL y la clave
quedan en el código del formulario). Usarla solo en celulares de sede, con una
clave larga, y revisar periódicamente el historial del Sheet.

## Balance rápido (pestaña en el Sheet)

`crear_balance_plantilla.py` genera `exportacion/Balance_para_importar.xlsx` con una
pestaña **Balance** lista para importar en la planilla de gestión
(**Archivo → Importar → Subir → Insertar hoja(s) nueva(s)**). Sin código ni Apps Script:

- Celdas amarillas **Desde/Hasta**: saldo inicial, ingresos, egresos, saldo neto y
  saldo al cierre del período, además de cuotas cobradas (cantidad y monto).
- **Modelo de una sola fuente (importante):** las cuotas viven solo en
  `cobro_cuotas` —el conector ya no crea el movimiento espejo en
  `movimientos_caja`. El balance suma los ingresos de `movimientos_caja` que
  no son cuota (excluye las filas viejas categoría `Cuota Social`/`Inscripción`
  y, en Reportes, las filas con `cuota_id`) **más** el total de cuotas de
  `cobro_cuotas` en una sola línea. Las filas espejo históricas se pueden
  borrar de `movimientos_caja` (filtro por categoría) previa copia de respaldo;
  el balance no las necesita para nada.
- Tabla **por mes** (ingresos, egresos, saldo del mes y acumulado) y tablas
  **por categoría**, todo con `SUMIFS`/`COUNTIFS` sobre `movimientos_caja` y
  `cobro_cuotas`. Se recalcula solo al cargar datos (también desde `admin.html`).
- Meses nuevos: copiar hacia abajo la última fila mensual. Categorías nuevas:
  agregar una fila en su tabla.

La misma vista también está disponible como reporte en el celular
(`docs/reportes.html`, enlace desde
`admin.html`): tarjetas de cuotas/ingresos/egresos/saldo neto/saldo inicial/
saldo al cierre, tablas por mes y por categoría, cuotas por socio y libro
diario con saldo acumulado, con filtros desde/hasta e impresión. Para
activarla hay que actualizar el código del proyecto de Apps Script con la
función `_reporte` de `apps_script/Codigo.gs` (conservando `CLAVE_ADMIN` e
`ID_PLANILLA` ya configurados) e implementar una **nueva versión** de la
misma implementación (la URL `/exec` no cambia).

El **ingreso es único** para todo el panel (`docs/js/acceso.js`): usuario
(`USUARIO_ADMIN` en Apps Script) + contraseña (`CLAVE_ADMIN`), recordado solo
en el celular de sede. La misma credencial sirve en Administración, Matriz y
Reportes; si está recordada, cada página carga sola.

En la solapa **Caja** hay además el listado de movimientos de caja (formato
Libro Diario) con botones **＋ Agregar / ✏️ Modificar / 🚫 Anular** por fila;
modificar y anular reutilizan el editor de movimientos ya existente.
Anular pone el tipo en `Anulado` (queda en el historial, no suma en
balances ni reportes). Las filas espejo de cuota no aparecen en el listado:
se editan desde Editar cuota / Matriz.

La **matriz anual de cuotas** (como la de Render) está en `docs/matriz.html`,
con enlace desde `admin.html`: tabla por socio con ✓/– por mes, inscripción y
total, y botón **Descargar PDF** (A4 horizontal generado en el navegador).
Usa el modo `matriz` de `Codigo.gs` (actualizar el script y implementar nueva
versión, conservando `CLAVE_ADMIN`/`ID_PLANILLA`; la URL no cambia).

## Limitaciones aceptadas

- Sin login propio complejo: la edición directa del Sheet es por permisos de
  Google; el formulario móvil (`admin.html`) usa una clave simple compartida
  de sede (ver sección anterior).
- Sin cobro rápido online de cobradores: los cobros los carga sede en el Sheet.
- Sin WhatsApp automático.
- La consulta pública muestra estado y períodos, nunca DNI/teléfono/monto.
  Ojo: quien adivine un N° de socio puede ver su estado al día/debe (es lo
  pedido); el DNI se compara por hash en el navegador.
- `docs/datos.json` sí se versiona en GitHub (es público y sanitizado); los
  Excel con datos personales, nunca (`.gitignore`).
- Respaldo mensual recomendado: descargar el Sheet como `.xlsx` y guardarlo
  fuera de GitHub/Drive compartido.

## Archivos operativos

| Archivo | Para qué |
|---|---|
| `1_exportar_desde_supabase.bat` | Exportar base → Excel de gestión + regenerar web |
| `2_actualizar_web.bat` | Desde el Excel descargado del Sheet → regenerar `docs/` |
| `exportar_supabase_a_excel.py` | `--completo` = respaldo total con hashes |
| `generar_datos_publicos.py` | `--desde-db` (base) o `--excel <xlsx>` (Sheet) |
