/**
 * Conector movil <-> Google Sheet del Centro (Google Apps Script, gratis). v2
 *
 * Instalacion (una sola vez, con la cuenta duena de la planilla de gestion):
 * 1. Abrir la planilla de gestion (la que tiene socios, cobro_cuotas, etc.).
 * 2. Extension -> Apps Script. Borrar lo que haya y pegar TODO este archivo.
 * 3. En las tres constantes de abajo:
 *      - USUARIO_ADMIN: usuario del ingreso (ej.: "admin").
 *      - CLAVE_ADMIN: contrasena (la misma del celular).
 *      - ID_PLANILLA: el codigo entre "/d/" y "/edit" de tu planilla.
 *        NUNCA versionar la clave real en el repo.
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
const USUARIO_ADMIN = "admin";
const CLAVE_ADMIN = "CLAVE";
const ID_PLANILLA = "";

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
  if (p.callback && p.reporte) {
    return _jsonp(p.callback, _reporteSeguro(p));
  }
  if (p.callback && p.matriz) {
    return _jsonp(p.callback, _matrizSeguro(p));
  }
  if (p.callback && p.socios) {
    return _jsonp(p.callback, _sociosListaSeguro(p));
  }
  if (p.callback && p.cobradores) {
    return _jsonp(p.callback, _cobradoresSeguro(p));
  }
  if (p.callback && p.editar_buscar) {
    return _jsonp(p.callback, _buscarCobrosSeguro(p));
  }
  if (p.callback && p.editar_buscar_mov) {
    return _jsonp(p.callback, _buscarMovimientosSeguro(p));
  }
  if (p.callback && p.socios_buscar) {
    return _jsonp(p.callback, _buscarSociosSeguro(p));
  }
  if (p.callback && p.novedades_buscar) {
    return _jsonp(p.callback, _buscarNovedadesSeguro(p));
  }
  if (p.callback && p.config_leer) {
    return _jsonp(p.callback, _configSeguro(p));
  }
  if (p.callback && p.movimientos_listar) {
    return _jsonp(p.callback, _listarMovimientosSeguro(p));
  }
  return ContentService.createTextOutput("Centro de Jubilados - administracion movil OK");
}

function doPost(e) {
  const p = (e && e.parameter) || {};
  return _json(_ejecutarSeguro(p));
}

function _accesoValido(p) {
  const usuario = String((p && p.usuario) || "").trim().toLowerCase();
  const clave = String((p && p.clave) || "").trim();
  // Compatibilidad: las versiones anteriores solo mandaban clave.
  if (!usuario) return clave === CLAVE_ADMIN;
  return usuario === String(USUARIO_ADMIN).trim().toLowerCase() && clave === CLAVE_ADMIN;
}

function _ejecutarSeguro(p) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (!_accesoValido(p)) {
      return { ok: false, error: "Usuario o clave incorrectos" };
    }
    if (p.tipo_form === "socio_guardar") return _guardarSocio(p);
    if (p.tipo_form === "novedad_guardar") return _guardarNovedad(p);
    if (p.tipo_form === "config_guardar") return _guardarConfig(p);
    if (p.tipo_form === "movimiento_editar") return _editarMovimiento(p);
    if (p.tipo_form === "cuota_editar") return _editarCuota(p);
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

function _buscarSocio(nroSocio) {
  const hoja = _hoja("socios");
  const ultima = hoja.getLastRow();
  if (ultima < 2) return null;
  // Columnas: A=id, B=nro_socio, C=apellido, D=nombre (segun el Excel exportado)
  const valores = hoja.getRange(2, 1, ultima - 1, 4).getValues();
  const buscado = String(nroSocio || "").replace(/\D/g, "");
  if (!buscado) return null;
  for (let i = 0; i < valores.length; i++) {
    const id = String(valores[i][0]).replace(/\D/g, "");
    const nro = String(valores[i][1]).replace(/\D/g, "");
    if (nro === buscado || id === buscado) {
      return {
        id: valores[i][0],
        nombre: (String(valores[i][2] || "") + ", " + String(valores[i][3] || ""))
          .trim().replace(/,$/, ""),
      };
    }
  }
  return null;
}

function _buscarSocioId(nroSocio) {
  const socio = _buscarSocio(nroSocio);
  return socio ? socio.id : null;
}

function _slugComprobante(texto) {
  const limpio = String(texto || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return limpio || "SIN-DATO";
}

function _comprobanteAuto(prefijo, categoriaOApellido, fecha) {
  const mm = String(fecha.getMonth() + 1).padStart(2, "0");
  return prefijo + "-" + _slugComprobante(categoriaOApellido) + "-" + mm + "-" + fecha.getFullYear();
}

function _comprobanteUnico(hoja, columnaIdx, base, usados) {
  // Evita repetir un codigo automatico ya presente en la hoja (sufijo -2, -3...)
  if (!usados[base]) {
    const valores = hoja.getDataRange().getValues();
    let encontrados = 0;
    for (let i = 1; i < valores.length; i++) {
      if (String(valores[i][columnaIdx] || "").trim() === base) encontrados += 1;
    }
    usados[base] = encontrados;
  }
  usados[base] += 1;
  return usados[base] === 1 ? base : base + "-" + usados[base];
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
  // Replica registrar_cuota de la app Flask: divide el total en N meses,
  // una fila por mes en cobro_cuotas + su movimiento de caja por mes,
  // y avisa si algun mes ya figura pagado.
  const socio = _buscarSocio(p.nro_socio);
  if (!socio) throw new Error("Socio no encontrado: " + p.nro_socio);
  const socioId = socio.id;
  const montoTotal = _round2(_numero(p.monto, "monto"));
  if (!(montoTotal > 0)) throw new Error("El monto debe ser mayor que cero");

  let tipoConcepto = String(p.tipo_concepto || "cuota_mensual").trim();
  if (tipoConcepto === "Cuota Social") tipoConcepto = "cuota_mensual"; // compat. v1
  const validos = ["cuota_mensual", "cuota_semestral", "cuota_anual",
                   "cuota_personalizada", "inscripcion", "otro"];
  if (validos.indexOf(tipoConcepto) < 0) tipoConcepto = "cuota_mensual";

  const fechaCobro = _aFecha(p.fecha) || new Date();
  let asignaciones = [];

  if (tipoConcepto === "inscripcion" || tipoConcepto === "otro") {
    const periodo = tipoConcepto === "inscripcion"
      ? "Inscripción " + fechaCobro.getFullYear()
      : String(p.periodo || "").trim();
    if (!periodo) throw new Error("Debe indicar el período que se está cobrando");
    asignaciones = [{
      periodo: periodo, mes: "", anio: fechaCobro.getFullYear(), monto: montoTotal,
    }];
  } else {
    const porConcepto = {cuota_mensual: 1, cuota_semestral: 6, cuota_anual: 12};
    let cantidad = Number(p.cantidad_meses);
    if (!cantidad) cantidad = porConcepto[tipoConcepto] || 1;
    if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > 12) {
      throw new Error("La cantidad de meses debe estar entre 1 y 12");
    }
    const inicio = String(p.mes_inicio || "").match(/^(\d{4})-(\d{2})$/);
    if (!inicio) throw new Error("Seleccione el primer mes que cubrirá el pago");
    let anioP = Number(inicio[1]), mesP = Number(inicio[2]);
    if (!mesP || mesP < 1 || mesP > 12) throw new Error("Seleccione el primer mes que cubrirá el pago");
    const periodos = [];
    for (let i = 0; i < cantidad; i++) {
      periodos.push([anioP, mesP]);
      mesP += 1;
      if (mesP > 12) { mesP = 1; anioP += 1; }
    }

    // Control de meses ya pagados (mismo criterio que la matriz)
    const hojaCobros = _hoja("cobro_cuotas");
    const filasCobros = hojaCobros.getDataRange().getValues();
    const yaPagados = {};
    for (let i = 1; i < filasCobros.length; i++) {
      const c = filasCobros[i];
      if (String(c[3]) !== String(socioId)) continue;
      const estado = String(c[10] || "").trim().toLowerCase();
      if (estado && estado !== "pagado") continue;
      const cubiertos = _periodosCubiertos({
        periodo: c[4], mes: c[5], anio: c[6], fecha: _aFecha(c[2]),
      });
      cubiertos.forEach(function (par) { yaPagados[par[0] + "-" + par[1]] = true; });
    }
    for (let i = 0; i < periodos.length; i++) {
      if (yaPagados[periodos[i][0] + "-" + periodos[i][1]]) {
        throw new Error("El período " + MESES_ES[periodos[i][1] - 1] + " " + periodos[i][0]
          + " ya figura pagado. Revise los meses seleccionados");
      }
    }

    const importePorMes = _round2(montoTotal / cantidad);
    let resto = montoTotal;
    asignaciones = periodos.map(function (par, idx) {
      const importe = idx === periodos.length - 1 ? _round2(resto) : importePorMes;
      resto = _round2(resto - importePorMes);
      return {
        periodo: MESES_ES[par[1] - 1] + " " + par[0],
        mes: par[1], anio: par[0], monto: importe,
      };
    });
  }

  const reciboManual = String(p.nro_recibo || "").trim();
  const apellido = String(socio.nombre || "").split(",")[0].trim();
  const usadosComprobantes = {};
  const metodo = p.metodo_pago || "Efectivo";
  const hoja = _hoja("cobro_cuotas");
  // Modelo contable unico: la cuota vive SOLO en cobro_cuotas (con recibo y
  // cobrador). NO se crea movimiento espejo en movimientos_caja: el balance
  // suma las cuotas desde cobro_cuotas en una sola linea (como el balance viejo).

  let primerId = null;
  asignaciones.forEach(function (asignacion) {
    if (reciboManual) {
      asignacion.comprobante = reciboManual;
    } else {
      const fechaAsig = new Date(
        Number(asignacion.anio) || fechaCobro.getFullYear(),
        (Number(asignacion.mes) || fechaCobro.getMonth() + 1) - 1, 1);
      const base = _comprobanteAuto("R", apellido, fechaAsig);
      asignacion.comprobante = _comprobanteUnico(hoja, 1, base, usadosComprobantes);
    }
    const id = _proximoId(hoja);
    if (primerId === null) primerId = id;
    hoja.appendRow([
      id, asignacion.comprobante, p.fecha || _iso(fechaCobro), socioId, asignacion.periodo,
      asignacion.mes, asignacion.anio, asignacion.monto, metodo,
      "", "PAGADO", tipoConcepto, p.observaciones || "",
    ]);
  });

  return {
    ok: true, tipo: "cuota", id: primerId, socio_id: socioId,
    comprobante: asignaciones.length ? asignaciones[0].comprobante : "",
    cantidad: asignaciones.length, total: montoTotal,
    primerPeriodo: asignaciones[0] ? asignaciones[0].periodo : "",
    ultimoPeriodo: asignaciones.length ? asignaciones[asignaciones.length - 1].periodo : "",
  };
}

/* ---------------- Editar / anular un cobro ya cargado ---------------- */
function _filaCobroPorId(id) {
  const hoja = _hoja("cobro_cuotas");
  const ultima = hoja.getLastRow();
  if (ultima < 2) return { hoja: hoja, fila: -1 };
  const valores = hoja.getRange(2, 1, ultima - 1, 1).getValues();
  const buscado = String(id || "").replace(/\D/g, "");
  for (let i = 0; i < valores.length; i++) {
    if (String(valores[i][0]).replace(/\D/g, "") === buscado) {
      return { hoja: hoja, fila: i + 2 };
    }
  }
  return { hoja: hoja, fila: -1 };
}

function _normalizarTexto(s) {
  return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function _buscarCobrosSeguro(p) {
  try {
    if (!_accesoValido(p)) return { ok: false, error: "Usuario o clave incorrectos" };
    const consulta = _normalizarTexto(p.q);
    const digitos = String(p.q || "").replace(/\D/g, "");
    if (!consulta && !digitos) return { ok: true, resultados: [] };

    const sociosPorId = {};
    const filasSocios = _hoja("socios").getDataRange().getValues();
    for (let i = 1; i < filasSocios.length; i++) {
      const s = filasSocios[i];
      sociosPorId[String(s[0])] = {
        nro_socio: String(s[1] || s[0] || ""),
        nombre: (String(s[2] || "").toUpperCase() + ", " + String(s[3] || ""))
          .trim().replace(/,$/, ""),
      };
    }

    const resultados = [];
    const filas = _hoja("cobro_cuotas").getDataRange().getValues();
    for (let i = 1; i < filas.length; i++) {
      const c = filas[i];
      const socio = sociosPorId[String(c[3])] || { nro_socio: String(c[3] || ""), nombre: "" };
      const nombreNorm = _normalizarTexto(socio.nombre);
      const reciboNorm = _normalizarTexto(c[1]);
      const coincide =
        (digitos && (socio.nro_socio === digitos || String(c[0]) === digitos)) ||
        (consulta && (nombreNorm.indexOf(consulta) >= 0 || reciboNorm.indexOf(consulta) >= 0));
      if (!coincide) continue;
      const fecha = _aFecha(c[2]);
      resultados.push({
        id: c[0], nro_recibo: String(c[1] || ""), fecha: fecha ? _iso(fecha) : "",
        socio_id: c[3], nro_socio: socio.nro_socio, socio_nombre: socio.nombre,
        periodo: String(c[4] || ""), mes: c[5] === "" ? "" : Number(c[5]),
        anio: c[6] === "" ? "" : Number(c[6]), monto: _round2(c[7]),
        metodo_pago: String(c[8] || "Efectivo"), cobrador_id: c[9],
        estado: String(c[10] || "PAGADO").toUpperCase(), tipo_concepto: String(c[11] || ""),
        observaciones: String(c[12] || ""),
      });
    }
    resultados.sort(function (a, b) {
      return (a.fecha < b.fecha ? 1 : -1) || (Number(b.id) - Number(a.id));
    });
    return { ok: true, resultados: resultados.slice(0, 25) };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}

function _editarCuota(p) {
  const encontrado = _filaCobroPorId(p.id);
  if (encontrado.fila < 0) throw new Error("Cobro no encontrado: " + p.id);
  const hoja = encontrado.hoja;
  const fila = encontrado.fila;
  const valores = hoja.getRange(fila, 1, 1, 13).getValues()[0];

  if (p.accion === "anular") {
    hoja.getRange(fila, 11).setValue("ANULADO");
    return { ok: true, accion: "anular", id: valores[0] };
  }

  const monto = _round2(_numero(p.monto, "monto"));
  if (!(monto > 0)) throw new Error("El monto debe ser mayor que cero");

  const mesTexto = String(p.mes || "").trim();
  const anioTexto = String(p.anio || "").trim();
  let mes = "", anio = "";
  let periodo = String(p.periodo || "").trim();
  if (mesTexto || anioTexto) {
    mes = Number(mesTexto);
    anio = Number(anioTexto);
    if (!Number.isInteger(mes) || mes < 1 || mes > 12 || !Number.isInteger(anio) || anio < 1900) {
      throw new Error("Mes o año inválidos");
    }
    if (!periodo) periodo = MESES_ES[mes - 1] + " " + anio;
    // El mes no puede quedar duplicado en otro cobro pagado del mismo socio
    const socioId = String(valores[3]);
    const todas = hoja.getDataRange().getValues();
    for (let i = 1; i < todas.length; i++) {
      if (i + 1 === fila) continue;
      const c = todas[i];
      if (String(c[3]) !== socioId) continue;
      const estado = String(c[10] || "").trim().toLowerCase();
      if (estado && estado !== "pagado") continue;
      const cubiertos = _periodosCubiertos({
        periodo: c[4], mes: c[5], anio: c[6], fecha: _aFecha(c[2]),
      });
      for (let j = 0; j < cubiertos.length; j++) {
        if (cubiertos[j][0] === anio && cubiertos[j][1] === mes) {
          throw new Error("Ese mes ya figura pagado en otro cobro de este socio ("
            + MESES_ES[mes - 1] + " " + anio + ")");
        }
      }
    }
  }

  // Solo se tocan los campos editables; id, socio y tipo_concepto quedan como estan.
  hoja.getRange(fila, 2).setValue(String(p.nro_recibo || "").trim());
  if (p.fecha) hoja.getRange(fila, 3).setValue(_iso(_aFecha(p.fecha)));
  hoja.getRange(fila, 5).setValue(periodo);
  hoja.getRange(fila, 6).setValue(mes);
  hoja.getRange(fila, 7).setValue(anio);
  hoja.getRange(fila, 8).setValue(monto);
  if (p.metodo_pago) hoja.getRange(fila, 9).setValue(String(p.metodo_pago).trim());
  hoja.getRange(fila, 13).setValue(String(p.observaciones || "").trim());

  return {
    ok: true, accion: "editar", id: valores[0],
    periodo: periodo, mes: mes, anio: anio, monto: monto,
  };
}

/* ---------------- Editar / anular un ingreso o egreso ----------------
   Solo movimientos sin cuota_id (las cuotas se editan en cobro_cuotas).
   Anular = tipo "Anulado": queda en el historial, pero no suma en
   balance, reportes ni en la pestaña Balance. */
function _filaMovimientoPorId(id) {
  const hoja = _hoja("movimientos_caja");
  const ultima = hoja.getLastRow();
  if (ultima < 2) return { hoja: hoja, fila: -1 };
  const valores = hoja.getRange(2, 1, ultima - 1, 1).getValues();
  const buscado = String(id || "").replace(/\D/g, "");
  for (let i = 0; i < valores.length; i++) {
    if (String(valores[i][0]).replace(/\D/g, "") === buscado) {
      return { hoja: hoja, fila: i + 2 };
    }
  }
  return { hoja: hoja, fila: -1 };
}

function _buscarMovimientosSeguro(p) {
  try {
    if (!_accesoValido(p)) return { ok: false, error: "Usuario o clave incorrectos" };
    const consulta = _normalizarTexto(p.q);
    const digitos = String(p.q || "").replace(/\D/g, "");
    if (!consulta && !digitos) return { ok: true, resultados: [] };

    const resultados = [];
    const filas = _hoja("movimientos_caja").getDataRange().getValues();
    for (let i = 1; i < filas.length; i++) {
      const m = filas[i];
      if (String(m[9] || "").trim() !== "") continue; // espejo de cuota: no editable aca
      const conceptoNorm = _normalizarTexto(m[4]);
      const categoriaNorm = _normalizarTexto(m[3]);
      const comprobanteNorm = _normalizarTexto(m[6]);
      const coincide =
        (digitos && String(m[0]) === digitos) ||
        (consulta && (conceptoNorm.indexOf(consulta) >= 0 ||
          categoriaNorm.indexOf(consulta) >= 0 ||
          comprobanteNorm.indexOf(consulta) >= 0));
      if (!coincide) continue;
      const fecha = _aFecha(m[1]);
      resultados.push({
        id: m[0], fecha: fecha ? _iso(fecha) : "", tipo: String(m[2] || ""),
        categoria: String(m[3] || ""), concepto: String(m[4] || ""),
        monto: _round2(m[5]), comprobante: String(m[6] || ""),
        interviene: String(m[7] || ""), metodo: String(m[8] || "Efectivo"),
        observaciones: String(m[10] || ""),
      });
    }
    resultados.sort(function (a, b) {
      return (a.fecha < b.fecha ? 1 : -1) || (Number(b.id) - Number(a.id));
    });
    return { ok: true, resultados: resultados.slice(0, 25) };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}

function _editarMovimiento(p) {
  const encontrado = _filaMovimientoPorId(p.id);
  if (encontrado.fila < 0) throw new Error("Movimiento no encontrado: " + p.id);
  const hoja = encontrado.hoja;
  const fila = encontrado.fila;
  const valores = hoja.getRange(fila, 1, 1, 11).getValues()[0];
  if (String(valores[9] || "").trim() !== "") {
    throw new Error("Este movimiento corresponde a un cobro de cuota: editalo desde Editar cuota");
  }

  if (p.accion === "anular") {
    hoja.getRange(fila, 3).setValue("Anulado");
    return { ok: true, accion: "anular", id: valores[0] };
  }

  const monto = _round2(_numero(p.monto, "monto"));
  if (!(monto > 0)) throw new Error("El monto debe ser mayor que cero");
  const tipo = String(p.tipo || "").trim() === "Ingreso" ? "Ingreso" : "Egreso";

  hoja.getRange(fila, 2).setValue(p.fecha || valores[1]);
  hoja.getRange(fila, 3).setValue(tipo);
  hoja.getRange(fila, 4).setValue(String(p.categoria || "").trim());
  hoja.getRange(fila, 5).setValue(String(p.concepto || "").trim());
  hoja.getRange(fila, 6).setValue(monto);
  hoja.getRange(fila, 7).setValue(String(p.comprobante || "").trim());
  hoja.getRange(fila, 8).setValue(String(p.interviene || "").trim());
  if (p.metodo) hoja.getRange(fila, 9).setValue(String(p.metodo).trim());
  hoja.getRange(fila, 11).setValue(String(p.observaciones || "").trim());

  return { ok: true, accion: "editar", id: valores[0], tipo: tipo, monto: monto };
}

/* ---------------- Listado de Caja (Libro Diario editable) ---------------- */
function _listarMovimientosSeguro(p) {
  try {
    if (!_accesoValido(p)) return { ok: false, error: "Usuario o clave incorrectos" };
    const limite = Math.min(500, Math.max(10, Number(p.limite) || 100));
    const resultados = [];
    const filas = _hoja("movimientos_caja").getDataRange().getValues();
    for (let i = 1; i < filas.length; i++) {
      const m = filas[i];
      if (String(m[9] || "").trim() !== "") continue; // espejo de cuota: vive en cobro_cuotas
      const fecha = _aFecha(m[1]);
      resultados.push({
        id: m[0], fecha: fecha ? _iso(fecha) : "", tipo: String(m[2] || ""),
        categoria: String(m[3] || ""), concepto: String(m[4] || ""),
        monto: _round2(m[5]), comprobante: String(m[6] || ""),
        interviene: String(m[7] || ""), metodo: String(m[8] || "Efectivo"),
        observaciones: String(m[10] || ""),
      });
    }
    resultados.sort(function (a, b) {
      return (a.fecha < b.fecha ? 1 : -1) || (Number(b.id) - Number(a.id));
    });
    return { ok: true, resultados: resultados.slice(0, limite), total: resultados.length };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}

/* ---------------- Panel: socios (ABM), novedades y configuración ----------------
   Socios: columnas id, nro_socio, apellido, nombre, dni, fecha_nacimiento,
           telefono, email, direccion, fecha_ingreso, estado, observaciones,
           whatsapp_autorizado, whatsapp_autorizado_en.
   La baja es por estado (nunca se borra una fila con movimientos):
   - si el socio tiene cobros/movimientos, pasa a estado Baja (conserva historial);
   - si no tiene movimientos, la fila se elimina.
   Novedades: id, titulo, contenido, imagen, fecha_publicacion, activa, orden.
   wa_plantilla/cierre: textos fijos del portal (sin clave extra). */
function _filaSocioPorId(id) {
  const hoja = _hoja("socios");
  const ultima = hoja.getLastRow();
  if (ultima < 2) return { hoja: hoja, fila: -1 };
  const valores = hoja.getRange(2, 1, ultima - 1, 1).getValues();
  const buscado = String(id || "").replace(/\D/g, "");
  for (let i = 0; i < valores.length; i++) {
    if (String(valores[i][0]).replace(/\D/g, "") === buscado) {
      return { hoja: hoja, fila: i + 2 };
    }
  }
  return { hoja: hoja, fila: -1 };
}

function _tieneHistorialSocio(socioId) {
  const buscado = String(socioId);
  const cobros = _hoja("cobro_cuotas").getDataRange().getValues();
  for (let i = 1; i < cobros.length; i++) {
    if (String(cobros[i][3]) === buscado) return true;
  }
  return false;
}

function _buscarSociosSeguro(p) {
  try {
    if (!_accesoValido(p)) return { ok: false, error: "Usuario o clave incorrectos" };
    const consulta = _normalizarTexto(p.q);
    const digitos = String(p.q || "").replace(/\D/g, "");
    if (!consulta && !digitos) return { ok: true, resultados: [] };
    const resultados = [];
    const filas = _hoja("socios").getDataRange().getValues();
    for (let i = 1; i < filas.length; i++) {
      const s = filas[i];
      const nombreNorm = _normalizarTexto(s[2] + " " + s[3]);
      const dniNorm = String(s[4] || "").replace(/\D/g, "");
      const coincide =
        (digitos && (String(s[0]) === digitos || String(s[1]) === digitos || dniNorm === digitos)) ||
        (consulta && nombreNorm.indexOf(consulta) >= 0);
      if (!coincide) continue;
      const fn = _aFecha(s[5]);
      const fi = _aFecha(s[9]);
      resultados.push({
        id: s[0], nro_socio: String(s[1] || s[0] || ""),
        nombre: (String(s[2] || "").toUpperCase() + ", " + String(s[3] || ""))
          .trim().replace(/,$/, ""),
        apellido: String(s[2] || ""), primer_nombre: String(s[3] || ""),
        dni: String(s[4] || ""), fecha_nacimiento: fn ? _iso(fn) : "",
        telefono: String(s[6] || ""), email: String(s[7] || ""),
        direccion: String(s[8] || ""), fecha_ingreso: fi ? _iso(fi) : "",
        estado: String(s[10] || "Activo"), observaciones: String(s[11] || ""),
      });
    }
    resultados.sort(function (a, b) {
      return a.nombre < b.nombre ? -1 : (a.nombre > b.nombre ? 1 : 0);
    });
    return { ok: true, resultados: resultados.slice(0, 25) };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}

function _guardarSocio(p) {
  const apellido = String(p.apellido || "").trim();
  const nombre = String(p.nombre || "").trim();
  const dni = String(p.dni || "").replace(/\D/g, "");
  if (!apellido || !nombre || !dni) throw new Error("Apellido, nombre y DNI son obligatorios");
  const estado = ["Activo", "Inactivo", "Vitalicio", "Baja"].indexOf(String(p.estado || "Activo"))
    >= 0 ? String(p.estado) : "Activo";

  const hoja = _hoja("socios");
  const filas = hoja.getDataRange().getValues();
  let id = null;
  if (p.accion === "editar") {
    const encontrado = _filaSocioPorId(p.id);
    if (encontrado.fila < 0) throw new Error("Socio no encontrado: " + p.id);
    id = filas[encontrado.fila - 1][0];
    for (let i = 1; i < filas.length; i++) {
      if (String(filas[i][0]) === String(id)) continue;
      if (String(filas[i][4] || "").replace(/\D/g, "") === dni) {
        throw new Error("Ese DNI ya pertenece a otro socio");
      }
    }
    const f = encontrado.fila;
    hoja.getRange(f, 3).setValue(apellido);
    hoja.getRange(f, 4).setValue(nombre);
    hoja.getRange(f, 5).setValue(dni);
    hoja.getRange(f, 6).setValue(p.fecha_nacimiento || "");
    hoja.getRange(f, 7).setValue(String(p.telefono || "").trim());
    hoja.getRange(f, 8).setValue(String(p.email || "").trim());
    hoja.getRange(f, 9).setValue(String(p.direccion || "").trim());
    hoja.getRange(f, 10).setValue(p.fecha_ingreso || "");
    hoja.getRange(f, 11).setValue(estado);
    hoja.getRange(f, 12).setValue(String(p.observaciones || "").trim());
    return { ok: true, accion: "editar", id: id, nro_socio: String(filas[f - 1][1] || id) };
  }

  if (p.accion === "bajar") {
    const encontrado = _filaSocioPorId(p.id);
    if (encontrado.fila < 0) throw new Error("Socio no encontrado: " + p.id);
    const f = encontrado.fila;
    const conHistorial = _tieneHistorialSocio(filas[f - 1][0]);
    if (conHistorial) {
      hoja.getRange(f, 11).setValue("Baja");
      return { ok: true, accion: "bajar", modo: "baja", id: filas[f - 1][0] };
    }
    hoja.deleteRow(f);
    return { ok: true, accion: "bajar", modo: "eliminar", id: filas[f - 1][0] };
  }

  // Alta nueva
  for (let i = 1; i < filas.length; i++) {
    if (String(filas[i][4] || "").replace(/\D/g, "") === dni) {
      throw new Error("Ya existe un socio con ese DNI");
    }
  }
  id = _proximoId(hoja);
  hoja.appendRow([
    id, id, apellido, nombre, dni, p.fecha_nacimiento || "",
    String(p.telefono || "").trim(), String(p.email || "").trim(),
    String(p.direccion || "").trim(), p.fecha_ingreso || "",
    estado, String(p.observaciones || "").trim(), false, "",
  ]);
  return { ok: true, accion: "alta", id: id, nro_socio: String(id) };
}

function _buscarNovedadesSeguro(p) {
  try {
    if (!_accesoValido(p)) return { ok: false, error: "Usuario o clave incorrectos" };
    const resultados = [];
    const filas = _hoja("novedades").getDataRange().getValues();
    for (let i = 1; i < filas.length; i++) {
      const n = filas[i];
      const fecha = _aFecha(n[4]);
      resultados.push({
        id: n[0], titulo: String(n[1] || ""), contenido: String(n[2] || ""),
        imagen: String(n[3] || ""), fecha_publicacion: fecha ? _iso(fecha) : "",
        activa: n[5] === true || String(n[5]).trim().toLowerCase() === "true",
        orden: Number(n[6]) || 0,
      });
    }
    resultados.sort(function (a, b) {
      return (b.activa - a.activa) || (b.fecha_publicacion < a.fecha_publicacion ? -1 : 1);
    });
    return { ok: true, resultados: resultados };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}

function _guardarNovedad(p) {
  const titulo = String(p.titulo || "").trim();
  if (!titulo) throw new Error("El título de la novedad es obligatorio");
  const activa = String(p.activa || "") === "on" || String(p.activa || "") === "true";
  const hoja = _hoja("novedades");

  if (p.accion === "eliminar") {
    const filas = hoja.getDataRange().getValues();
    let fila = -1;
    for (let i = 1; i < filas.length; i++) {
      if (String(filas[i][0]) === String(p.id)) { fila = i + 1; break; }
    }
    if (fila < 0) throw new Error("Novedad no encontrada: " + p.id);
    hoja.deleteRow(fila);
    return { ok: true, accion: "eliminar", id: p.id };
  }

  if (p.accion === "editar") {
    const filas = hoja.getDataRange().getValues();
    let fila = -1;
    for (let i = 1; i < filas.length; i++) {
      if (String(filas[i][0]) === String(p.id)) { fila = i + 1; break; }
    }
    if (fila < 0) throw new Error("Novedad no encontrada: " + p.id);
    hoja.getRange(fila, 2).setValue(titulo);
    hoja.getRange(fila, 3).setValue(String(p.contenido || "").trim());
    hoja.getRange(fila, 4).setValue(String(p.imagen || "").trim());
    hoja.getRange(fila, 6).setValue(activa);
    hoja.getRange(fila, 7).setValue(Number(p.orden) || 0);
    return { ok: true, accion: "editar", id: p.id };
  }

  const id = _proximoId(hoja);
  hoja.appendRow([
    id, titulo, String(p.contenido || "").trim(), String(p.imagen || "").trim(),
    p.fecha_publicacion || _iso(new Date()), activa, Number(p.orden) || 0,
  ]);
  return { ok: true, accion: "alta", id: id };
}

function _configSeguro(p) {
  try {
    if (!_accesoValido(p)) return { ok: false, error: "Usuario o clave incorrectos" };
    const planilla = _planilla();
    const filas = _hoja("configuracion_cuotas").getDataRange().getValues();
    const valores = (filas.length > 1 && filas[1].length >= 5) ? filas[1] : [1, 2000, 1500, 2000, 2000];
    return {
      ok: true, planilla: planilla.getName(),
      valor_cuota_mensual: Number(valores[1]) || 0,
      valor_anual_promocional: Number(valores[2]) || 0,
      valor_anual_estandar: Number(valores[3]) || 0,
      valor_inscripcion: Number(valores[4]) || 0,
    };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}

function _guardarConfig(p) {
  const hoja = _hoja("configuracion_cuotas");
  const filas = hoja.getDataRange().getValues();
  const valores = {
    valor_cuota_mensual: _numero(p.valor_cuota_mensual, "valor_cuota_mensual"),
    valor_anual_promocional: _numero(p.valor_anual_promocional, "valor_anual_promocional"),
    valor_anual_estandar: _numero(p.valor_anual_estandar, "valor_anual_estandar"),
    valor_inscripcion: _numero(p.valor_inscripcion, "valor_inscripcion"),
  };
  Object.keys(valores).forEach(function (campo) {
    const v = valores[campo];
    if (!(v >= 0)) throw new Error("El " + campo.replace(/_/g, " ") + " no es válido");
  });
  if (filas.length < 2) {
    hoja.appendRow([1, valores.valor_cuota_mensual, valores.valor_anual_promocional,
      valores.valor_anual_estandar, valores.valor_inscripcion, _iso(new Date())]);
  } else {
    hoja.getRange(2, 2).setValue(valores.valor_cuota_mensual);
    hoja.getRange(2, 3).setValue(valores.valor_anual_promocional);
    hoja.getRange(2, 4).setValue(valores.valor_anual_estandar);
    hoja.getRange(2, 5).setValue(valores.valor_inscripcion);
    hoja.getRange(2, 6).setValue(_iso(new Date()));
  }
  return { ok: true, accion: "guardar", valores: valores };
}

// Orden de columnas movimientos_caja:
// id, fecha, tipo, categoria, concepto, monto, comprobante, interviene,
// metodo, cuota_id, observaciones
function _cargarMovimiento(p) {
  if (!p.concepto) throw new Error("Falta el concepto");
  const tipo = p.tipo === "Egreso" ? "Egreso" : "Ingreso";
  const hoja = _hoja("movimientos_caja");
  const id = _proximoId(hoja);
  const categoria = p.categoria || "Varios";
  let comprobante = String(p.comprobante || "").trim();
  if (!comprobante) {
    const fechaMov = _aFecha(p.fecha) || new Date();
    const base = _comprobanteAuto(tipo === "Egreso" ? "E" : "I", categoria, fechaMov);
    comprobante = _comprobanteUnico(hoja, 6, base, {});
  }
  hoja.appendRow([
    id, p.fecha || "", tipo, categoria, p.concepto,
    _numero(p.monto, "monto"), comprobante, p.interviene || "",
    p.metodo || "Efectivo", "", p.observaciones || "",
  ]);
  return { ok: true, tipo: "movimiento", id: id, comprobante: comprobante };
}

/* ---------------- Reportes (docs/reportes.html) ---------------- */
const MESES_ES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
                  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];

function _reporteSeguro(p) {
  try {
    if (!_accesoValido(p)) return { ok: false, error: "Usuario o clave incorrectos" };
    return _reporte(p);
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}

function _aFecha(valor) {
  if (!valor) return null;
  if (valor instanceof Date) {
    return new Date(valor.getFullYear(), valor.getMonth(), valor.getDate());
  }
  const texto = String(valor).trim().slice(0, 10);
  let partes = texto.split("-");
  if (partes.length === 3 && partes[0].length === 4) {
    return new Date(Number(partes[0]), Number(partes[1]) - 1, Number(partes[2]));
  }
  partes = texto.split("/");
  if (partes.length === 3) {
    return new Date(Number(partes[2]), Number(partes[1]) - 1, Number(partes[0]));
  }
  return null;
}

function _iso(fecha) {
  const dos = function (n) { return String(n).padStart(2, "0"); };
  return fecha.getFullYear() + "-" + dos(fecha.getMonth() + 1) + "-" + dos(fecha.getDate());
}

function _fechaTxt(fecha) {
  const dos = function (n) { return String(n).padStart(2, "0"); };
  return dos(fecha.getDate()) + "/" + dos(fecha.getMonth() + 1) + "/" + fecha.getFullYear();
}

function _round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }

function _reporte(p) {
  const hoy = new Date();
  const desde = _aFecha(p.desde) || new Date(hoy.getFullYear(), 0, 1);
  const hasta = _aFecha(p.hasta) || new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  if (desde > hasta) throw new Error("La fecha Desde es posterior a Hasta");

  const planilla = _planilla();
  const mov = _hoja("movimientos_caja");
  const filasMov = mov.getDataRange().getValues();

  let saldoInicial = 0, totalIngresos = 0, totalEgresos = 0;
  const catIngreso = {}, catEgreso = {}, porMesMap = {};
  const diarioCrudo = [];

  for (let i = 1; i < filasMov.length; i++) {
    const f = filasMov[i];
    const fecha = _aFecha(f[1]);
    if (!fecha) continue;
    const tipo = String(f[2] || "").trim().toLowerCase();
    // Espejo historico de una cuota (cuota_id cargado): no suma aca, la cuota
    // se suma una sola vez desde cobro_cuotas (como el balance_periodic viejo).
    if (String(f[9] || "").trim() !== "") continue;
    const esIngreso = tipo === "ingreso";
    const esEgreso = tipo === "egreso";
    if (!esIngreso && !esEgreso) continue;
    const monto = _round2(f[5]);
    const categoria = String(f[3] || "(sin categoría)").trim() || "(sin categoría)";
    if (fecha < desde) { saldoInicial += esIngreso ? monto : -monto; continue; }
    if (fecha > hasta) continue;

    if (esIngreso) totalIngresos += monto; else totalEgresos += monto;
    const mapa = esIngreso ? catIngreso : catEgreso;
    if (!mapa[categoria]) mapa[categoria] = { categoria: categoria, cantidad: 0, total: 0 };
    mapa[categoria].cantidad += 1;
    mapa[categoria].total = _round2(mapa[categoria].total + monto);

    const claveMes = fecha.getFullYear() + "-" + String(fecha.getMonth() + 1).padStart(2, "0");
    if (!porMesMap[claveMes]) porMesMap[claveMes] = { ingresos: 0, egresos: 0 };
    if (esIngreso) porMesMap[claveMes].ingresos += monto; else porMesMap[claveMes].egresos += monto;

    diarioCrudo.push({
      _fecha: fecha, _id: Number(f[0]) || 0,
      fecha: _fechaTxt(fecha), tipo: esIngreso ? "Ingreso" : "Egreso",
      categoria: categoria, concepto: String(f[4] || ""), comprobante: String(f[6] || ""),
      metodo: String(f[8] || ""), monto: monto,
      ingreso: esIngreso ? monto : 0, egreso: esEgreso ? monto : 0,
      observaciones: String(f[10] || ""),
    });
  }

  // El libro diario y la tabla mensual se arman despues de sumar las cuotas
  // desde cobro_cuotas, para no contarlas dos veces.

  // Cuotas por socio en el periodo (detalle como en el balance original)
  const sociosPorId = {};
  const hojaSocios = _hoja("socios");
  const filasSocios = hojaSocios.getDataRange().getValues();
  for (let i = 1; i < filasSocios.length; i++) {
    const s = filasSocios[i];
    sociosPorId[String(s[0])] = {
      nro_socio: String(s[1] || s[0] || ""),
      nombre: (String(s[2] || "").toUpperCase() + ", " + String(s[3] || "")).trim().replace(/,$/, ""),
      dni: String(s[4] || ""),
    };
  }
  const cob = _hoja("cobro_cuotas");
  const filasCob = cob.getDataRange().getValues();
  const cuotasMap = {};
  let cuotasCantidad = 0, cuotasMonto = 0, cuotasAntes = 0;
  for (let i = 1; i < filasCob.length; i++) {
    const c = filasCob[i];
    const estado = String(c[10] || "PAGADO").trim().toLowerCase();
    if (estado !== "pagado") continue;
    const fecha = _aFecha(c[2]);
    if (!fecha) continue;
    const monto = _round2(c[7]);
    if (fecha < desde) { cuotasAntes = _round2(cuotasAntes + monto); continue; }
    if (fecha > hasta) continue;
    const socioId = String(c[3] || "");
    const socio = sociosPorId[socioId] || { nro_socio: socioId, nombre: "", dni: "" };
    const claveSocio = socioId || socio.nro_socio;
    if (!cuotasMap[claveSocio]) {
      cuotasMap[claveSocio] = {
        socio_id: claveSocio, nro_socio: socio.nro_socio, nombre: socio.nombre,
        dni: socio.dni, cantidad: 0, total: 0, ultimaFecha: "", _ultimaMs: 0, _periodos: {},
      };
    }
    const reg = cuotasMap[claveSocio];
    reg.cantidad += 1;
    reg.total = _round2(reg.total + monto);
    if (fecha.getTime() > reg._ultimaMs) { reg._ultimaMs = fecha.getTime(); reg.ultimaFecha = _fechaTxt(fecha); }
    const periodo = String(c[4] || "").trim();
    if (periodo) reg._periodos[periodo] = true;
    cuotasCantidad += 1;
    cuotasMonto = _round2(cuotasMonto + monto);

    // La cuota entra una sola vez: al mes (por fecha de cobro) y al libro diario.
    const claveMesCobro = fecha.getFullYear() + "-" + String(fecha.getMonth() + 1).padStart(2, "0");
    if (!porMesMap[claveMesCobro]) porMesMap[claveMesCobro] = { ingresos: 0, egresos: 0 };
    porMesMap[claveMesCobro].ingresos = _round2(porMesMap[claveMesCobro].ingresos + monto);
    diarioCrudo.push({
      _fecha: fecha, _id: Number(c[0]) || 0,
      fecha: _fechaTxt(fecha), tipo: "Ingreso", categoria: "Cuotas",
      concepto: "Cobro " + periodo + " - Socio: " + socio.nombre,
      comprobante: String(c[1] || ""), metodo: String(c[8] || ""), monto: monto,
      ingreso: monto, egreso: 0, observaciones: String(c[12] || ""),
    });
  }
  const cuotasPorSocio = Object.keys(cuotasMap).map(function (claveSocio) {
    const reg = cuotasMap[claveSocio];
    return {
      nro_socio: reg.nro_socio, nombre: reg.nombre, dni: reg.dni,
      cantidad: reg.cantidad, total: reg.total,
      periodos: Object.keys(reg._periodos).join(", ").slice(0, 160),
      ultimaFecha: reg.ultimaFecha,
    };
  }).sort(function (a, b) { return b.total - a.total; });

  const saldoInicialTotal = _round2(saldoInicial + cuotasAntes);
  diarioCrudo.sort(function (a, b) { return (a._fecha - b._fecha) || (a._id - b._id); });
  let saldoCursor = saldoInicialTotal;
  const diario = diarioCrudo.map(function (m) {
    saldoCursor = _round2(saldoCursor + (m.tipo === "Ingreso" ? m.monto : -m.monto));
    return {
      fecha: m.fecha, tipo: m.tipo, categoria: m.categoria, concepto: m.concepto,
      comprobante: m.comprobante, metodo: m.metodo, monto: m.monto,
      ingreso: m.ingreso, egreso: m.egreso, saldo: saldoCursor, observaciones: m.observaciones,
    };
  });

  const porMes = [];
  let acumulado = saldoInicialTotal;
  let anio = desde.getFullYear(), mes = desde.getMonth();
  while (anio < hasta.getFullYear() || (anio === hasta.getFullYear() && mes <= hasta.getMonth())) {
    const claveMes = anio + "-" + String(mes + 1).padStart(2, "0");
    const datosMes = porMesMap[claveMes] || { ingresos: 0, egresos: 0 };
    const saldoMes = _round2(datosMes.ingresos - datosMes.egresos);
    acumulado = _round2(acumulado + saldoMes);
    porMes.push({
      mes: claveMes, etiqueta: MESES_ES[mes] + " " + anio,
      ingresos: _round2(datosMes.ingresos), egresos: _round2(datosMes.egresos),
      saldo: saldoMes, acumulado: acumulado,
    });
    mes += 1;
    if (mes > 11) { mes = 0; anio += 1; }
  }

  const porCategoria = function (mapa) {
    return Object.keys(mapa).map(function (k) { return mapa[k]; })
      .sort(function (a, b) { return b.total - a.total; });
  };

  return {
    ok: true, desde: _iso(desde), hasta: _iso(hasta),
    saldoInicial: saldoInicialTotal,
    totalIngresosMovimientos: _round2(totalIngresos),
    totalIngresos: _round2(totalIngresos + cuotasMonto), totalEgresos: _round2(totalEgresos),
    saldoNeto: _round2(totalIngresos + cuotasMonto - totalEgresos),
    saldoCierre: _round2(saldoInicialTotal + totalIngresos + cuotasMonto - totalEgresos),
    cuotasCantidad: cuotasCantidad, cuotasMonto: _round2(cuotasMonto),
    porMes: porMes,
    ingresosPorCategoria: [
      { categoria: "Cuotas", cantidad: cuotasCantidad, total: _round2(cuotasMonto) },
    ].concat(porCategoria(catIngreso)),
    egresosPorCategoria: porCategoria(catEgreso),
    cuotasPorSocio: cuotasPorSocio,
    diario: diario,
  };
}

/* ---------------- Matriz anual de cuotas (docs/matriz.html) ----------------
   Replica routes/socios.py:_obtener_matriz_cuotas + _periodos_cubiertos. */
function _matrizSeguro(p) {
  try {
    if (!_accesoValido(p)) return { ok: false, error: "Usuario o clave incorrectos" };
    return _matriz(p);
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}

function _periodosCubiertos(c) {
  // c: {periodo, mes, anio, fecha(Date|null)} -> lista de [anio, mes]
  const periodo = String(c.periodo || "").trim().toLowerCase();
  let anio = c.anio ? Number(c.anio) : null;
  if (!anio) anio = c.fecha ? c.fecha.getFullYear() : null;
  const anioEnPeriodo = periodo.match(/\b(?:19|20)\d{2}\b/);
  if (anioEnPeriodo) anio = Number(anioEnPeriodo[0]);
  const mes = c.mes ? Number(c.mes) : null;
  if (mes && mes >= 1 && mes <= 12 && anio) return [[anio, mes]];

  const mesesMap = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6,
                     jul: 7, ago: 8, sep: 9, oct: 10, nov: 11, dic: 12 };
  const prefijos = Object.keys(mesesMap);
  for (let i = 0; i < prefijos.length; i++) {
    if (periodo.indexOf(prefijos[i]) === 0 && anio) return [[anio, mesesMap[prefijos[i]]]];
  }
  if (!anio) return [];
  const rango = function (desde, hasta) {
    const lista = [];
    for (let m = desde; m <= hasta; m++) lista.push([anio, m]);
    return lista;
  };
  if (periodo.indexOf("anual") >= 0 || periodo.indexOf("año") >= 0 ||
      periodo.indexOf("ano") >= 0 || periodo.indexOf("completo") >= 0) {
    return rango(1, 12);
  }
  if (periodo.indexOf("semestre") >= 0) {
    if (periodo.indexOf("segundo") >= 0 || /\b2(?:do|°|º)?\s*semestre\b/.test(periodo) ||
        /\bsemestre\s*2\b/.test(periodo)) return rango(7, 12);
    if (periodo.indexOf("primer") >= 0 || /\b1(?:er|ro|°|º)?\s*semestre\b/.test(periodo) ||
        /\bsemestre\s*1\b/.test(periodo)) return rango(1, 6);
  }
  return [];
}

function _matriz(p) {
  const anio = Number(p.anio) || new Date().getFullYear();
  const planilla = _planilla();

  const cobradoresPorId = {};
  const filasCob = _hoja("cobradores").getDataRange().getValues();
  for (let i = 1; i < filasCob.length; i++) {
    const cob = filasCob[i];
    cobradoresPorId[String(cob[0])] =
      (String(cob[1] || "") + " " + String(cob[2] || "")).trim();
  }

  const cobrosPorSocio = {};
  const filasCuotas = _hoja("cobro_cuotas").getDataRange().getValues();
  for (let i = 1; i < filasCuotas.length; i++) {
    const c = filasCuotas[i];
    const estado = String(c[10] || "").trim().toLowerCase();
    if (estado && estado !== "pagado") continue;
    const fecha = _aFecha(c[2]);
    const anioCobro = c[6] ? Number(c[6]) : (fecha ? fecha.getFullYear() : null);
    if (anioCobro !== anio) continue;
    const claveSocio = String(c[3] || "");
    if (!cobrosPorSocio[claveSocio]) cobrosPorSocio[claveSocio] = [];
    cobrosPorSocio[claveSocio].push({
      id: c[0], periodo: c[4], mes: c[5], anio: c[6], fecha: fecha,
      monto: _round2(c[7]), tipo_concepto: String(c[11] || ""),
      cobrador_id: c[9],
    });
  }

  const filasSocios = _hoja("socios").getDataRange().getValues();
  const socios = [];
  let totalActivos = 0;
  for (let i = 1; i < filasSocios.length; i++) {
    const s = filasSocios[i];
    const estadoSocio = String(s[10] || "Activo").trim();
    if (estadoSocio.toLowerCase() === "baja") continue;
    if (estadoSocio.toLowerCase() === "activo") totalActivos += 1;

    const meses = [false, false, false, false, false, false,
                   false, false, false, false, false, false];
    const montos = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    const cuotasPorMes = ["", "", "", "", "", "", "", "", "", "", "", ""];
    let inscripcion = false, inscripcionCuotaId = "", total = 0;
    const cobradores = [];
    const cobros = cobrosPorSocio[String(s[0])] || [];
    cobros.forEach(function (cobro) {
      total = _round2(total + cobro.monto);
      const concepto = cobro.tipo_concepto.toLowerCase();
      const periodoTxt = String(cobro.periodo || "").trim().toLowerCase();
      if (concepto.indexOf("inscrip") >= 0 || periodoTxt.indexOf("inscrip") >= 0) {
        inscripcion = true;
        inscripcionCuotaId = cobro.id;
      }
      let nombreCobrador = cobradoresPorId[String(cobro.cobrador_id || "")] || "";
      if (!nombreCobrador) nombreCobrador = "Sede Central";
      if (cobradores.indexOf(nombreCobrador) < 0) cobradores.push(nombreCobrador);

      const periodos = _periodosCubiertos(cobro);
      if (!periodos.length) return;
      const importeMensual = _round2(cobro.monto / periodos.length);
      let resto = cobro.monto;
      periodos.forEach(function (par, idx) {
        const importe = idx === periodos.length - 1
          ? _round2(resto) : importeMensual;
        resto = _round2(resto - importeMensual);
        if (par[0] === anio) {
          meses[par[1] - 1] = true;
          montos[par[1] - 1] = _round2(montos[par[1] - 1] + importe);
          cuotasPorMes[par[1] - 1] = cobro.id;
        }
      });
    });

    socios.push({
      nro_socio: String(s[1] || s[0] || ""),
      nombre: (String(s[2] || "").toUpperCase() + ", " + String(s[3] || ""))
        .trim().replace(/,$/, ""),
      cobradores: cobradores,
      inscripcion: inscripcion,
      inscripcionCuotaId: inscripcionCuotaId,
      meses: meses,
      montosPorMes: montos,
      cuotasPorMes: cuotasPorMes,
      total: total,
    });
  }
  socios.sort(function (a, b) { return a.nombre < b.nombre ? -1 : (a.nombre > b.nombre ? 1 : 0); });

  return {
    ok: true, anio: anio, totalActivos: totalActivos,
    planilla: planilla.getName(),
    socios: socios,
  };
}

/* ---------------- Lista de socios para el buscador de carga (protegida) ---------------- */
function _sociosListaSeguro(p) {
  try {
    if (!_accesoValido(p)) return { ok: false, error: "Usuario o clave incorrectos" };
    const filas = _hoja("socios").getDataRange().getValues();
    const socios = [];
    for (let i = 1; i < filas.length; i++) {
      const s = filas[i];
      const estadoSocio = String(s[10] || "Activo").trim().toLowerCase();
      if (estadoSocio === "baja") continue;
      socios.push({
        nro_socio: String(s[1] || s[0] || ""),
        nombre: (String(s[2] || "").toUpperCase() + ", " + String(s[3] || ""))
          .trim().replace(/,$/, ""),
      });
    }
    socios.sort(function (a, b) { return a.nombre < b.nombre ? -1 : (a.nombre > b.nombre ? 1 : 0); });
    return { ok: true, socios: socios };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}

/* ---------------- Cobradores para el desplegable "Interviene" (protegido) ---------------- */
function _cobradoresSeguro(p) {
  try {
    if (!_accesoValido(p)) return { ok: false, error: "Usuario o clave incorrectos" };
    const filas = _hoja("cobradores").getDataRange().getValues();
    const cobradores = [];
    for (let i = 1; i < filas.length; i++) {
      const c = filas[i];
      const habilitado = c[6];
      const deshabilitado = habilitado === false ||
        String(habilitado || "").trim().toLowerCase() === "false";
      if (deshabilitado) continue;
      const nombre = (String(c[1] || "") + " " + String(c[2] || "")).trim();
      if (!nombre) continue;
      cobradores.push({ id: c[0], nombre: nombre });
    }
    cobradores.sort(function (a, b) { return a.nombre < b.nombre ? -1 : (a.nombre > b.nombre ? 1 : 0); });
    return { ok: true, cobradores: cobradores };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}
