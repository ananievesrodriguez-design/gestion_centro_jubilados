/**
 * Conector movil <-> Google Sheet del Centro (Google Apps Script, gratis). v2
 *
 * Instalacion (una sola vez, con la cuenta duena de la planilla de gestion):
 * 1. Abrir la planilla de gestion (la que tiene socios, cobro_cuotas, etc.).
 * 2. Extension -> Apps Script. Borrar lo que haya y pegar TODO este archivo.
 * 3. En las dos constantes de abajo:
 *      - CLAVE_ADMIN: una clave larga (la misma que se escribe en el celular).
 *      - ID_PLANILLA: el codigo entre "/d/" y "/edit" en la URL de la planilla
 *        de gestion. Ej.: docs.google.com/spreadsheets/d/ESTE-CODIGO/edit
 *    (Con el ID, el script escribe SIEMPRE en esa planilla, aunque el proyecto
 *     se haya creado desde otra hoja vacia.)
 * 4. Implementar -> Administrar implementaciones -> Nueva implementacion ->
 *    Aplicacion web: Ejecutar como Yo, Acceso Cualquiera -> Implementar ->
 *    autorizar -> la URL /exec va en docs/js/admin.js (CONFIG.endpoint).
 *    Si ya existia una implementacion, usar "Nueva version" con la misma URL.
 *
 * Diagnostico: abrir en el navegador la URL /exec?diag=1 muestra a que
 * planilla esta apuntando y que pestanas tiene.
 *
 * Recibe cargas desde docs/admin.html y agrega filas a cobro_cuotas
 * (con su Ingreso asociado en caja) y a movimientos_caja.
 */
const CLAVE_ADMIN = "CAMBIAR-ESTA-CLAVE-LARGA";
const ID_PLANILLA = ""; // <-- pegar el ID de tu planilla de gestion (entre /d/ y /edit)

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.diag) {
    try {
      const planilla = _planilla();
      const pestanas = planilla.getSheets().map(function (h) { return h.getName(); });
      return ContentService.createTextOutput(
        "OK\nPlanilla: " + planilla.getName() + "\nPestanas: " + pestanas.join(", "));
    } catch (err) {
      return ContentService.createTextOutput("ERROR: " + err);
    }
  }
  if (p.callback && p.tipo_form) {
    const resultado = _ejecutarSeguro(p);
    return _jsonp(p.callback, resultado);
  }
  return ContentService.createTextOutput("Centro de Jubilados - administracion movil OK");
}

function doPost(e) {
  const p = (e && e.parameter) || {};
  return _json(_ejecutarSeguro(p));
}

function _ejecutarSeguro(p) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (!p.clave || p.clave !== CLAVE_ADMIN) {
      return { ok: false, error: "Clave incorrecta" };
    }
    if (p.tipo_form === "cuota") return _cargarCuota(p);
    if (p.tipo_form === "movimiento") return _cargarMovimiento(p);
    return { ok: false, error: "Falta tipo_form" };
  } catch (err) {
    return { ok: false, error: String(err) };
  } finally {
    lock.releaseLock();
  }
}

function _json(objeto) {
  return ContentService.createTextOutput(JSON.stringify(objeto))
    .setMimeType(ContentService.MimeType.JSON);
}

function _jsonp(callback, objeto) {
  if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(callback || "")) {
    return _json({ ok: false, error: "callback invalido" });
  }
  return ContentService.createTextOutput(callback + "(" + JSON.stringify(objeto) + ");")
    .setMimeType(ContentService.MimeType.JAVASCRIPT);
}

function _planilla() {
  if (ID_PLANILLA) return SpreadsheetApp.openById(ID_PLANILLA);
  const activa = SpreadsheetApp.getActiveSpreadsheet();
  if (!activa) {
    throw new Error("Este script no esta vinculado a ninguna planilla. "
      + "Pega el ID_PLANILLA de la planilla de gestion en el codigo.");
  }
  return activa;
}

function _hoja(nombre) {
  const planilla = _planilla();
  const hoja = planilla.getSheetByName(nombre);
  if (!hoja) {
    const pestanas = planilla.getSheets().map(function (h) { return h.getName(); });
    throw new Error("No existe la pestana " + nombre + " en la planilla '"
      + planilla.getName() + "'. Pestanas actuales: " + pestanas.join(", "));
  }
  return hoja;
}

function _proximoId(hoja) {
  const ultima = hoja.getLastRow();
  if (ultima < 2) return 1;
  const valores = hoja.getRange(2, 1, ultima - 1, 1).getValues();
  let maximo = 0;
  valores.forEach(function (fila) {
    const n = Number(fila[0]);
    if (!isNaN(n) && n > maximo) maximo = n;
  });
  return maximo + 1;
}

function _buscarSocioId(nroSocio) {
  const hoja = _hoja("socios");
  const ultima = hoja.getLastRow();
  if (ultima < 2) return null;
  // Columnas: A=id, B=nro_socio (segun el Excel exportado)
  const valores = hoja.getRange(2, 1, ultima - 1, 2).getValues();
  const buscado = String(nroSocio || "").replace(/\D/g, "");
  if (!buscado) return null;
  for (let i = 0; i < valores.length; i++) {
    const id = String(valores[i][0]).replace(/\D/g, "");
    const nro = String(valores[i][1]).replace(/\D/g, "");
    if (nro === buscado || id === buscado) return valores[i][0];
  }
  return null;
}

function _numero(valor, campo) {
  const n = Number(String(valor || "").replace(",", "."));
  if (isNaN(n)) throw new Error("Monto invalido en " + campo);
  return n;
}

// Orden de columnas cobro_cuotas:
// id, nro_recibo, fecha_cobro, socio_id, periodo, mes, anio, monto,
// metodo_pago, cobrador_id, estado, tipo_concepto, observaciones
function _cargarCuota(p) {
  const socioId = _buscarSocioId(p.nro_socio);
  if (socioId === null) throw new Error("Socio no encontrado: " + p.nro_socio);
  const monto = _numero(p.monto, "monto");
  const hoja = _hoja("cobro_cuotas");
  const id = _proximoId(hoja);
  hoja.appendRow([
    id, p.nro_recibo || "", p.fecha || "", socioId, p.periodo || "",
    Number(p.mes) || "", Number(p.anio) || "", monto, p.metodo_pago || "Efectivo",
    "", "PAGADO", p.tipo_concepto || "Cuota Social", p.observaciones || "",
  ]);

  // Su movimiento de caja (Ingreso / Cuota Social), como en la app original.
  const caja = _hoja("movimientos_caja");
  caja.appendRow([
    _proximoId(caja), p.fecha || "", "Ingreso", "Cuota Social",
    "Cuota socio N° " + p.nro_socio, monto, p.nro_recibo || "", "",
    p.metodo_pago || "Efectivo", id, p.observaciones || "",
  ]);
  return { ok: true, tipo: "cuota", id: id, socio_id: socioId };
}

// Orden de columnas movimientos_caja:
// id, fecha, tipo, categoria, concepto, monto, comprobante, interviene,
// metodo, cuota_id, observaciones
function _cargarMovimiento(p) {
  if (!p.concepto) throw new Error("Falta el concepto");
  const tipo = p.tipo === "Egreso" ? "Egreso" : "Ingreso";
  const hoja = _hoja("movimientos_caja");
  const id = _proximoId(hoja);
  hoja.appendRow([
    id, p.fecha || "", tipo, p.categoria || "Varios", p.concepto,
    _numero(p.monto, "monto"), p.comprobante || "", p.interviene || "",
    p.metodo || "Efectivo", "", p.observaciones || "",
  ]);
  return { ok: true, tipo: "movimiento", id: id };
}
