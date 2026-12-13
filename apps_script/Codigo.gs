/**
 * Conector movil <-> Google Sheet del Centro (Google Apps Script, gratis).
 *
 * Instalacion (una sola vez, en la cuenta duena del Sheet):
 * 1. Abrir el Google Sheet de gestion -> Extension -> Apps Script.
 * 2. Borrar el codigo que haya y pegar TODO este archivo.
 * 3. Cambiar CLAVE_ADMIN por una clave larga (la misma que se escribe en docs/admin.html).
 * 4. Implementar -> Nueva implementacion -> Aplicacion web:
 *      - Descripcion: Centro administracion
 *      - Ejecutar como: Yo
 *      - Quien tiene acceso: Cualquiera
 *    -> Implementar (autorizar el acceso a la planilla) -> copiar la URL /exec.
 * 5. Pegar esa URL en docs/js/admin.js (CONFIG.endpoint) y subir con git push.
 *
 * Recibe cargas desde docs/admin.html (celular) y agrega filas a:
 *  - cobro_cuotas     (con su movimiento de Ingreso asociado en caja)
 *  - movimientos_caja (ingresos/egresos manuales)
 */
const CLAVE_ADMIN = "CAMBIAR-ESTA-CLAVE-LARGA";

function doGet() {
  return ContentService.createTextOutput("Centro de Jubilados - administracion movil OK");
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const p = e && e.parameter ? e.parameter : {};
    if (!p.clave || p.clave !== CLAVE_ADMIN) {
      return _json({ ok: false, error: "Clave incorrecta" });
    }
    if (p.tipo_form === "cuota") return _json(_cargarCuota(p));
    if (p.tipo_form === "movimiento") return _json(_cargarMovimiento(p));
    return _json({ ok: false, error: "Falta tipo_form" });
  } catch (err) {
    return _json({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function _json(objeto) {
  return ContentService.createTextOutput(JSON.stringify(objeto))
    .setMimeType(ContentService.MimeType.JSON);
}

function _hoja(nombre) {
  const hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nombre);
  if (!hoja) throw new Error("No existe la pestana " + nombre);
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
