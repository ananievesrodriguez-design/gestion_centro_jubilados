/* Administracion movil del Centro: carga cuotas e ingresos/egresos en el Google Sheet.
   Backend gratis: Google Apps Script (apps_script/Codigo.gs) desplegado como aplicacion web.
   Pegar abajo la URL de implementacion (termina en /exec). Mientras este vacia,
   el formulario valida localmente pero NO guarda nada. */
"use strict";
const CONFIG = {
    endpoint: "https://script.google.com/macros/s/AKfycbzfU_BxUU7tgeovBkrq23Iy5Ue4DlDUQv9TfSUrFQaTbNr08X5S_AGiQc-9ZLdRgJcx/exec", // URL de implementacion de Apps Script v2 (protegida por CLAVE_ADMIN en el Sheet)
    claveRecordarKey: "centroAdminClave",
};
const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
               "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const $ = (id) => document.getElementById(id);
const hoyISO = () => {
    const f = new Date();
    return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, "0")}-${String(f.getDate()).padStart(2, "0")}`;
};

/* ---------- Campo de clave (uno por formulario, mismo valor compartido) ---------- */
function crearCampoClave(contenedor) {
    contenedor.innerHTML = `
        <label>Clave de sede</label>
        <input type="password" class="clave-input" autocomplete="current-password"
               placeholder="La misma clave configurada en Apps Script">
        <label class="check-clave">
            <input type="checkbox" class="clave-recordar"> Recordar en este celular
        </label>`;
    const clave = localStorage.getItem(CONFIG.claveRecordarKey) || "";
    if (clave) {
        contenedor.querySelector(".clave-input").value = clave;
        contenedor.querySelector(".clave-recordar").checked = true;
    }
}
document.querySelectorAll(".clave-campo").forEach(crearCampoClave);
function claveCompleta(form) {
    const valor = form.querySelector(".clave-input").value.trim();
    if (form.querySelector(".clave-recordar").checked && valor) {
        localStorage.setItem(CONFIG.claveRecordarKey, valor);
    } else {
        localStorage.removeItem(CONFIG.claveRecordarKey);
    }
    return valor;
}

/* ---------- Pestañas Cuota / Movimiento ---------- */
function mostrarFormulario(esCuota) {
    $("formCuota").hidden = !esCuota;
    $("formMovimiento").hidden = esCuota;
    $("formEditar").hidden = true;
    $("tabCuota").classList.toggle("activa", esCuota);
    $("tabMovimiento").classList.toggle("activa", !esCuota);
    if ($("tabEditar")) $("tabEditar").classList.toggle("activa", false);
    $("tabCuota").setAttribute("aria-selected", String(esCuota));
    $("tabMovimiento").setAttribute("aria-selected", String(!esCuota));
    if ($("tabEditar")) $("tabEditar").setAttribute("aria-selected", "false");
}
function mostrarEditar() {
    $("formCuota").hidden = true;
    $("formMovimiento").hidden = true;
    $("formEditar").hidden = false;
    $("tabCuota").classList.toggle("activa", false);
    $("tabMovimiento").classList.toggle("activa", false);
    $("tabEditar").classList.toggle("activa", true);
    $("tabCuota").setAttribute("aria-selected", "false");
    $("tabMovimiento").setAttribute("aria-selected", "false");
    $("tabEditar").setAttribute("aria-selected", "true");
    $("buscarCobro").focus();
}
$("tabCuota").addEventListener("click", () => mostrarFormulario(true));
$("tabMovimiento").addEventListener("click", () => mostrarFormulario(false));
$("tabEditar").addEventListener("click", mostrarEditar);
$("tabIngreso").addEventListener("click", () => {
    $("movTipo").value = "Ingreso";
    $("tabIngreso").classList.add("activa"); $("tabEgreso").classList.remove("activa");
    actualizarAyudaComprobantes();
});
$("tabEgreso").addEventListener("click", () => {
    $("movTipo").value = "Egreso";
    $("tabEgreso").classList.add("activa"); $("tabIngreso").classList.remove("activa");
    actualizarAyudaComprobantes();
});

/* ---------- Defaults y autocompletado de socio ---------- */
let sociosPorNro = new Map();
let seleccionPendiente = null; // viene de la matriz: {socio, mes, cantidad, concepto}
function periodosDesde(mesInicioValor, cantidad) {
    const m = String(mesInicioValor || "").match(/^(\d{4})-(\d{2})$/);
    if (!m) return null;
    let anio = Number(m[1]), mes = Number(m[2]);
    if (!mes || mes < 1 || mes > 12) return null;
    const salida = [];
    for (let i = 0; i < cantidad; i++) {
        salida.push({anio, mes, etiqueta: `${MESES[mes - 1]} ${anio}`});
        mes += 1;
        if (mes > 12) { mes = 1; anio += 1; }
    }
    return salida;
}
function actualizarVistaPrevia() {
    actualizarAyudaComprobantes();
    const caja = $("vistaPreviaPeriodo");
    if ($("cuotaTipoConcepto").value === "inscripcion") {
        caja.textContent = "Pago único de inscripción (sin reparto por meses).";
        return;
    }
    const cantidad = Number($("cantidadMeses").value);
    const total = Number($("cuotaMonto").value);
    const periodos = periodosDesde($("mesInicio").value, Math.floor(cantidad));
    if (!periodos || !Number.isInteger(cantidad) || cantidad < 1 || cantidad > 12) {
        caja.textContent = "Elegí cuántos meses cubre y el primer mes.";
        return;
    }
    if (!(total > 0)) {
        caja.textContent = `Cubre ${periodos.map((p) => p.etiqueta).join(", ")}. Escribí el total que paga el socio.`;
        return;
    }
    const porMes = Math.round((total / cantidad) * 100) / 100;
    const dinero = (n) => "$" + Number(n).toLocaleString("es-AR", {minimumFractionDigits: 2});
    caja.textContent = cantidad === 1
        ? `${periodos[0].etiqueta}: ${dinero(total)}.`
        : `Se reparte en ${cantidad} meses de ${dinero(porMes)} cada uno: ${periodos.map((p) => p.etiqueta).join(", ")}.`;
}
function aplicarConceptoCuota() {
    const tipo = $("cuotaTipoConcepto").value;
    const esInscripcion = tipo === "inscripcion";
    $("grupoCantidadMeses").hidden = esInscripcion;
    $("avisoInscripcion").hidden = !esInscripcion;
    const cantidades = {cuota_mensual: 1, cuota_semestral: 6, cuota_anual: 12};
    if (cantidades[tipo]) $("cantidadMeses").value = String(cantidades[tipo]);
    const monto = $("cuotaTipoConcepto").selectedOptions[0]?.dataset.monto;
    if (monto) $("cuotaMonto").value = monto;
    actualizarVistaPrevia();
}
function normalizarTexto(s) {
    return String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}
function slugComprobante(texto) {
    return normalizarTexto(texto).toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "SIN-DATO";
}
function actualizarAyudaComprobantes() {
    const ayudaCuota = $("ayudaComprobanteCuota");
    if (ayudaCuota) {
        if ($("cuotaRecibo").value.trim()) {
            ayudaCuota.textContent = "Se guarda el número que escribiste.";
        } else {
            const socio = resolverSocio($("socioBusqueda").value);
            let apellido = socio && String(socio.nombreCompleto || "").includes(",")
                ? String(socio.nombreCompleto).split(",")[0].trim() : "";
            if (!apellido && String($("socioBusqueda").value || "").includes(",")) {
                apellido = String($("socioBusqueda").value).split(",")[0].trim();
            }
            const primero = periodosDesde($("mesInicio").value, 1);
            const sufijo = primero && primero[0]
                ? `${String(primero[0].mes).padStart(2, "0")}-${primero[0].anio}` : "MM-AAAA";
            ayudaCuota.textContent = apellido
                ? `Si lo dejás vacío se genera solo: R-${slugComprobante(apellido)}-${sufijo} por cada mes.`
                : "Si lo dejás vacío se genera solo: R-APELLIDO-MM-AAAA por cada mes.";
        }
    }
    const ayudaMov = $("ayudaComprobanteMov");
    if (ayudaMov) {
        if ($("movComprobante").value.trim()) {
            ayudaMov.textContent = "Se guarda el número que escribiste.";
        } else {
            const prefijo = $("movTipo").value === "Egreso" ? "E" : "I";
            const categoria = slugComprobante($("movCategoria").value || "Varios");
            const f = String($("movFecha").value || "").match(/^(\d{4})-(\d{2})/);
            const sufijo = f ? `${f[2]}-${f[1]}` : "MM-AAAA";
            ayudaMov.textContent = `Si lo dejás vacío se genera solo: ${prefijo}-${categoria}-${sufijo}.`;
        }
    }
}
function registrarSocio(nro, primerNombre, nombreCompleto) {
    const texto = String(nro ?? "").trim();
    if (!texto) return;
    const previo = sociosPorNro.get(texto) || {};
    sociosPorNro.set(texto, {
        nro_socio: texto,
        primer_nombre: primerNombre || previo.primer_nombre || "",
        nombreCompleto: nombreCompleto || previo.nombreCompleto || primerNombre || "",
    });
}
function nombreVisibleDe(socio) {
    return socio.nombreCompleto || socio.primer_nombre || String(socio.nro_socio);
}
/* Lista publica de respaldo (datos.json: numero + primer nombre). */
async function cargarSocios() {
    try {
        const respuesta = await fetch("datos.json", {cache: "no-cache"});
        if (!respuesta.ok) throw new Error("datos.json");
        const datos = await respuesta.json();
        (datos.consulta || []).forEach((socio) => {
            registrarSocio(socio.nro_socio, socio.primer_nombre, socio.primer_nombre);
        });
        aplicarSeleccionPendiente();
    } catch (error) { /* sin lista: se puede cargar igual escribiendo el numero */ }
}
/* Lista protegida (Apps Script, con clave): nombres completos para buscar por apellido. */
let promesaSociosProtegidos = null;
let claveSociosProtegidos = "";
async function cargarSociosProtegidos(clave) {
    if (!clave || !CONFIG.endpoint) return false;
    if (claveSociosProtegidos === clave && sociosPorNro.size && promesaSociosProtegidos) {
        return promesaSociosProtegidos;
    }
    promesaSociosProtegidos = (async () => {
        const resultado = await pedirJsonpParams(new URLSearchParams({socios: "1", clave}));
        if (!resultado || !resultado.ok) throw new Error((resultado && resultado.error) || "sin respuesta");
        (resultado.socios || []).forEach((socio) => {
            const partes = String(socio.nombre || "").split(",").map((p) => p.trim());
            const primerNombre = (partes[1] || socio.nombre || "").split(/\s+/)[0] || "";
            registrarSocio(socio.nro_socio, primerNombre, socio.nombre);
        });
        claveSociosProtegidos = clave;
        aplicarSeleccionPendiente();
        return true;
    })();
    try { return await promesaSociosProtegidos; }
    catch (error) { promesaSociosProtegidos = null; throw error; }
}
/* Desplegable "Interviene" (Ingreso/Egreso): cobradores de la tabla, con clave. */
let promesaCobradores = null;
let claveCobradores = "";
function poblarDesplegableCobradores(lista) {
    ["movInterviene", "editarMovInterviene"].forEach((idSelect) => {
        const select = $(idSelect);
        if (!select) return;
        const previo = select.value;
        select.innerHTML = "";
        const agregar = (valor, texto) => {
            const opcion = document.createElement("option");
            opcion.value = valor;
            opcion.textContent = texto;
            select.appendChild(opcion);
        };
        agregar("", "— Elegir (opcional) —");
        agregar("Sede Central", "Sede Central");
        (lista || []).forEach((cobrador) => {
            const nombre = String(cobrador.nombre || "").trim();
            if (nombre && nombre !== "Sede Central") agregar(nombre, nombre);
        });
        if (previo && Array.from(select.options).some((o) => o.value === previo)) {
            select.value = previo;
        }
    });
}
async function cargarCobradoresProtegidos(clave) {
    if (!clave || !CONFIG.endpoint) return false;
    if (claveCobradores === clave && promesaCobradores) return promesaCobradores;
    promesaCobradores = (async () => {
        const resultado = await pedirJsonpParams(new URLSearchParams({cobradores: "1", clave}));
        if (!resultado || !resultado.ok) throw new Error((resultado && resultado.error) || "sin respuesta");
        poblarDesplegableCobradores(resultado.cobradores || []);
        claveCobradores = clave;
        return true;
    })();
    try { return await promesaCobradores; }
    catch (error) { promesaCobradores = null; throw error; }
}
function candidatosSocios(texto) {
    const consulta = normalizarTexto(texto);
    const digitos = String(texto || "").replace(/\D/g, "");
    if (!consulta && !digitos) return [];
    const puntajes = [];
    sociosPorNro.forEach((socio) => {
        const nro = String(socio.nro_socio);
        const nombreNorm = normalizarTexto(socio.nombreCompleto || socio.primer_nombre || "");
        const primerNorm = normalizarTexto(socio.primer_nombre || "");
        let rango = 99;
        if (digitos && nro === digitos) rango = 0;
        else if (digitos && nro.startsWith(digitos)) rango = 1;
        else if (consulta && nombreNorm.startsWith(consulta)) rango = 2;
        else if (consulta && (nombreNorm.includes(consulta) || primerNorm.includes(consulta))) rango = 3;
        if (rango < 99) puntajes.push({socio, rango});
    });
    puntajes.sort((a, b) => (a.rango - b.rango) ||
        nombreVisibleDe(a.socio).localeCompare(nombreVisibleDe(b.socio), "es"));
    return puntajes.slice(0, 8).map((p) => p.socio);
}
function resolverSocio(texto) {
    const limpio = String(texto || "").trim();
    if (!limpio) return null;
    if (sociosPorNro.has(limpio)) return sociosPorNro.get(limpio);
    const alPrincipio = limpio.match(/^(\d+)\b/);
    if (alPrincipio && sociosPorNro.has(alPrincipio[1]) &&
        (limpio.length === alPrincipio[1].length || /^[\s\u2014-]/.test(limpio.slice(alPrincipio[1].length)))) {
        return sociosPorNro.get(alPrincipio[1]);
    }
    const consulta = normalizarTexto(limpio);
    let exacto = null, ambiguo = false;
    sociosPorNro.forEach((socio) => {
        const completo = normalizarTexto(socio.nombreCompleto || "");
        const primer = normalizarTexto(socio.primer_nombre || "");
        if (completo === consulta || primer === consulta) {
            if (exacto && exacto.nro_socio !== socio.nro_socio) ambiguo = true;
            exacto = socio;
        }
    });
    if (exacto && !ambiguo) return exacto;
    const candidatos = candidatosSocios(limpio);
    return candidatos.length === 1 ? candidatos[0] : null;
}
function seleccionarSocio(socio) {
    $("socioBusqueda").value = nombreVisibleDe(socio);
    $("socioNro").value = String(socio.nro_socio);
    $("socioSeleccionado").textContent = `Socio N° ${socio.nro_socio} — ${nombreVisibleDe(socio)}`;
    actualizarAyudaComprobantes();
    $("socioSugerencias").hidden = true;
    $("socioSugerencias").innerHTML = "";
}
function aplicarSeleccionPendiente() {
    if (!seleccionPendiente) return false;
    const socio = sociosPorNro.get(String(seleccionPendiente.socio)) ||
        resolverSocio(String(seleccionPendiente.socio));
    if (!socio) return false;
    const pend = seleccionPendiente;
    seleccionarSocio(socio);
    if (pend.concepto) {
        $("cuotaTipoConcepto").value = pend.concepto;
        aplicarConceptoCuota();
    }
    if (pend.mes) $("mesInicio").value = pend.mes;
    if (pend.cantidad) $("cantidadMeses").value = pend.cantidad;
    actualizarVistaPrevia();
    const primero = periodosDesde($("mesInicio").value, 1);
    const etiquetaMes = primero && primero[0] ? primero[0].etiqueta : "";
    const mesesTxt = Number(pend.cantidad) > 1
        ? `de ${pend.cantidad} meses desde ${etiquetaMes}`
        : etiquetaMes;
    mostrarEstado(`Cargando cuota ${mesesTxt} para ${nombreVisibleDe(socio)}. Revisá y tocá Guardar.`, "");
    $("formCuota").scrollIntoView({behavior: "smooth", block: "start"});
    seleccionPendiente = null;
    return true;
}
function refrescarBusqueda() {
    if (!aplicarSeleccionPendiente()) {
        actualizarDesdeBusqueda();
        mostrarSugerencias();
    }
}
function actualizarDesdeBusqueda() {
    const socio = resolverSocio($("socioBusqueda").value);
    $("socioNro").value = socio ? String(socio.nro_socio) : "";
    $("socioSeleccionado").textContent =
        socio ? `Socio N° ${socio.nro_socio} — ${nombreVisibleDe(socio)}` : "";
    actualizarAyudaComprobantes();
    return socio;
}
function mostrarSugerencias() {
    const caja = $("socioSugerencias");
    const lista = candidatosSocios($("socioBusqueda").value);
    if (!String($("socioBusqueda").value || "").trim() || !lista.length) {
        caja.hidden = true; caja.innerHTML = ""; return;
    }
    caja.innerHTML = "";
    lista.forEach((socio) => {
        const boton = document.createElement("button");
        boton.type = "button";
        boton.dataset.nro = String(socio.nro_socio);
        boton.textContent = `Socio N° ${socio.nro_socio} — ${nombreVisibleDe(socio)}`;
        caja.appendChild(boton);
    });
    caja.hidden = false;
}
$("socioSugerencias").addEventListener("pointerdown", (evento) => {
    const boton = evento.target.closest("button[data-nro]");
    if (!boton) return;
    evento.preventDefault();
    const socio = sociosPorNro.get(boton.dataset.nro);
    if (socio) seleccionarSocio(socio);
});
$("socioBusqueda").addEventListener("input", () => {
    actualizarDesdeBusqueda();
    mostrarSugerencias();
    // Con clave ya escrita, traer la lista completa (apellidos) una sola vez.
    const clave = document.querySelector("#formCuota .clave-input")?.value.trim() || "";
    const texto = $("socioBusqueda").value;
    if (clave && texto.trim().length >= 2 && claveSociosProtegidos !== clave) {
        cargarSociosProtegidos(clave)
            .then(() => refrescarBusqueda())
            .catch(() => { /* sigue la lista publica */ });
    }
});
$("socioBusqueda").addEventListener("focus", mostrarSugerencias);
$("socioBusqueda").addEventListener("blur", () => setTimeout(() => {
    $("socioSugerencias").hidden = true;
}, 180));
document.querySelectorAll(".clave-input").forEach((campo) => {
    campo.addEventListener("change", () => {
        const clave = campo.value.trim();
        if (!clave) return;
        cargarSociosProtegidos(clave).then(() => refrescarBusqueda()).catch(() => {});
        cargarCobradoresProtegidos(clave).catch(() => {});
    });
});
$("cuotaTipoConcepto").addEventListener("change", aplicarConceptoCuota);
$("cantidadMeses").addEventListener("input", actualizarVistaPrevia);
$("mesInicio").addEventListener("input", actualizarVistaPrevia);
$("mesInicio").addEventListener("change", actualizarVistaPrevia);
$("cuotaMonto").addEventListener("input", actualizarVistaPrevia);
$("cuotaRecibo").addEventListener("input", actualizarAyudaComprobantes);
$("movComprobante").addEventListener("input", actualizarAyudaComprobantes);
$("movCategoria").addEventListener("change", actualizarAyudaComprobantes);
$("movFecha").addEventListener("input", actualizarAyudaComprobantes);
$("movFecha").addEventListener("change", actualizarAyudaComprobantes);

/* ---------- Envio ---------- */
function mostrarEstado(texto, tipo) {
    const caja = $("estadoEnvio");
    caja.textContent = texto;
    caja.className = `estado-envio ${tipo || ""}`;
}
/* Apps Script no manda cabeceras CORS: se envia por JSONP (<script>) para poder
   leer la respuesta real {ok:true} o {ok:false, error:"..."} del conector. */
function pedirJsonpParams(params) {
    return new Promise((resolve, reject) => {
        const nombreCallback = `centroCb${Date.now()}`;
        const script = document.createElement("script");
        const limpiar = () => { delete window[nombreCallback]; script.remove(); };
        const timer = setTimeout(() => { limpiar(); reject(new Error("timeout")); }, 25000);
        window[nombreCallback] = (resultado) => { clearTimeout(timer); limpiar(); resolve(resultado); };
        script.onerror = () => { clearTimeout(timer); limpiar(); reject(new Error("error de red")); };
        params.set("callback", nombreCallback);
        script.src = `${CONFIG.endpoint}?${params.toString()}`;
        document.body.appendChild(script);
    });
}
function enviarPorJsonp(form, clave) {
    const params = new URLSearchParams(new FormData(form));
    params.set("clave", clave);
    return pedirJsonpParams(params);
}
async function enviarFormulario(form) {
    const clave = claveCompleta(form);
    if (!clave) { mostrarEstado("Escribí la clave de sede.", "error"); return false; }
    if (!CONFIG.endpoint) {
        mostrarEstado("Todavía no está conectado con la planilla: falta pegar la URL de Apps Script (ver ayuda abajo). No se guardó nada.", "error");
        return false;
    }
    const boton = form.querySelector("button[type=submit]");
    boton.disabled = true;
    mostrarEstado("Guardando en la planilla…", "");
    try {
        const resultado = await enviarPorJsonp(form, clave);
        if (resultado && resultado.ok) {
            mostrarEstado("✅ Guardado en la planilla. Podés seguir cargando.", "ok");
            return true;
        }
        const detalle = (resultado && resultado.error) || "sin respuesta del conector";
        mostrarEstado(`❌ No se guardó: ${detalle}. Revisá la clave y volvé a intentar.`, "error");
        return false;
    } catch (error) {
        mostrarEstado("No se pudo enviar (¿sin conexión?). Probá de nuevo.", "error");
        return false;
    } finally { boton.disabled = false; }
}
$("formCuota").addEventListener("submit", async (evento) => {
    evento.preventDefault();
    let socio = resolverSocio($("socioBusqueda").value);
    if (!socio) {
        // ultimo intento: traer la lista protegida con la clave escrita y re-resolver
        const clave = evento.target.querySelector(".clave-input")?.value.trim() || "";
        if (clave) {
            try { await cargarSociosProtegidos(clave); } catch (e) { /* sigue con lo que haya */ }
            socio = resolverSocio($("socioBusqueda").value);
            if (socio) seleccionarSocio(socio);
        }
    }
    if (!socio) { mostrarEstado("Elegí un socio de la lista (buscá por número, nombre o apellido y tocá su nombre).", "error"); return; }
    if (!evento.target.checkValidity()) { evento.target.reportValidity(); return; }
    if (await enviarFormulario(evento.target)) {
        $("cuotaRecibo").value = ""; $("cuotaObs").value = "";
        const volver = $("volverMatriz");
        if (volver) {
            const anioMatriz = ($("mesInicio").value || "").slice(0, 4);
            volver.href = `matriz.html${anioMatriz ? `?anio=${anioMatriz}` : ""}`;
            volver.hidden = false;
        }
        mostrarEstado("✅ Cuota guardada. Podés seguir cargando o volver a la matriz.", "ok");
    }
});
/* ---------- Editar / anular un cobro ya cargado ---------- */
function fechaCorta(iso) {
    const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : (iso || "-");
}
function abrirEditor(cobro) {
    $("editarId").value = String(cobro.id);
    $("editarFecha").value = cobro.fecha || "";
    $("editarMetodo").value = cobro.metodo_pago || "Efectivo";
    $("editarMes").value = cobro.mes === "" || cobro.mes == null ? "" : String(cobro.mes);
    $("editarAnio").value = cobro.anio === "" || cobro.anio == null ? "" : String(cobro.anio);
    $("editarPeriodo").value = cobro.periodo || "";
    $("editarMonto").value = String(cobro.monto ?? "");
    $("editarRecibo").value = cobro.nro_recibo || "";
    $("editarObs").value = cobro.observaciones || "";
    $("editorInfo").textContent =
        `Corrigiendo: Socio N° ${cobro.nro_socio} — ${cobro.socio_nombre} · ${cobro.periodo} · ${fechaCorta(cobro.fecha)} · $${Number(cobro.monto).toLocaleString("es-AR", {minimumFractionDigits: 2})} (${cobro.estado}). El socio no se puede cambiar desde acá.`;
    $("editorCuota").hidden = false;
    $("resultadosBuscar").hidden = true;
    document.querySelector("#formEditar button[type=submit]")?.focus();
}
let timerBusquedaEditar = null;
async function buscarCobros() {
    const caja = $("resultadosBuscar");
    const q = $("buscarCobro").value.trim();
    const clave = document.querySelector("#formEditar .clave-input")?.value.trim() || "";
    if (q.length < 2) { caja.hidden = true; caja.innerHTML = ""; return; }
    if (!clave) {
        caja.innerHTML = `<button type="button" disabled>Escribí la clave de sede para buscar.</button>`;
        caja.hidden = false;
        return;
    }
    try {
        const resultado = await pedirJsonpParams(new URLSearchParams({
            editar_buscar: "1", clave, q,
        }));
        if (!resultado || !resultado.ok) {
            mostrarEstado(`❌ No se pudo buscar: ${(resultado && resultado.error) || "sin respuesta del conector"}.`, "error");
            caja.hidden = true;
            return;
        }
        const lista = resultado.resultados || [];
        caja.innerHTML = "";
        if (!lista.length) {
            caja.innerHTML = `<button type="button" disabled>Sin cobros para “${q}”.</button>`;
        } else {
            lista.forEach((cobro) => {
                const boton = document.createElement("button");
                boton.type = "button";
                boton.dataset.cobro = JSON.stringify(cobro);
                boton.innerHTML = `#${cobro.id} · Socio N° ${cobro.nro_socio} — ${cobro.socio_nombre}` +
                    `<span class="sub">${cobro.periodo || "-"} · ${fechaCorta(cobro.fecha)} · $${Number(cobro.monto).toLocaleString("es-AR", {minimumFractionDigits: 2})} · ${cobro.estado}${cobro.nro_recibo ? " · " + cobro.nro_recibo : ""}</span>`;
                caja.appendChild(boton);
            });
        }
        caja.hidden = false;
    } catch (error) {
        mostrarEstado("No se pudo buscar (¿sin conexión?). Probá de nuevo.", "error");
    }
}
$("buscarCobro").addEventListener("input", () => {
    clearTimeout(timerBusquedaEditar);
    timerBusquedaEditar = setTimeout(buscarCobros, 350);
});
$("resultadosBuscar").addEventListener("pointerdown", (evento) => {
    const boton = evento.target.closest("button[data-cobro]");
    if (!boton) return;
    evento.preventDefault();
    try { abrirEditor(JSON.parse(boton.dataset.cobro)); } catch (e) { /* noop */ }
});
$("formEditar").addEventListener("submit", async (evento) => {
    evento.preventDefault();
    if (!evento.target.checkValidity()) { evento.target.reportValidity(); return; }
    if (await enviarFormulario(evento.target)) {
        mostrarEstado("✅ Cobro corregido. Volvé a buscar para seguir editando.", "ok");
        $("editorCuota").hidden = true;
        $("resultadosBuscar").hidden = true;
    }
});
$("btnAnular").addEventListener("click", async () => {
    const id = $("editarId").value;
    if (!id) return;
    const info = $("editorInfo").textContent;
    if (!window.confirm(`¿Anular este cobro?\n\n${info}\n\nEl cobro queda como ANULADO y deja de sumar en el balance y la matriz. No se borra el historial.`)) return;
    const clave = claveCompleta($("formEditar"));
    if (!clave) { mostrarEstado("Escribí la clave de sede.", "error"); return; }
    const boton = $("btnAnular");
    boton.disabled = true;
    try {
        const resultado = await pedirJsonpParams(new URLSearchParams({
            tipo_form: "cuota_editar", accion: "anular", id, clave,
        }));
        if (resultado && resultado.ok) {
            mostrarEstado("✅ Cobro anulado. Ya no suma en balances ni en la matriz.", "ok");
            $("editorCuota").hidden = true;
        } else {
            mostrarEstado(`❌ No se pudo anular: ${(resultado && resultado.error) || "sin respuesta del conector"}.`, "error");
        }
    } catch (error) {
        mostrarEstado("No se pudo enviar (¿sin conexión?). Probá de nuevo.", "error");
    } finally { boton.disabled = false; }
});

/* ---------- Corregir / anular un ingreso o egreso ya cargado ---------- */
function fijarTipoMovEditado(tipo) {
    const esIngreso = tipo === "Ingreso";
    $("editarMovTipoValor").value = esIngreso ? "Ingreso" : "Egreso";
    $("editTabIngreso").classList.toggle("activa", esIngreso);
    $("editTabEgreso").classList.toggle("activa", !esIngreso);
}
$("editTabIngreso").addEventListener("click", () => fijarTipoMovEditado("Ingreso"));
$("editTabEgreso").addEventListener("click", () => fijarTipoMovEditado("Egreso"));
function abrirEditorMovimiento(mov) {
    $("editarMovId").value = String(mov.id);
    fijarTipoMovEditado(mov.tipo === "Ingreso" ? "Ingreso" : "Egreso");
    $("editarMovFecha").value = mov.fecha || "";
    $("editarMovMetodo").value = mov.metodo || "Efectivo";
    $("editarMovCategoria").value = mov.categoria || "Varios";
    $("editarMovConcepto").value = mov.concepto || "";
    $("editarMovMonto").value = String(mov.monto ?? "");
    $("editarMovComprobante").value = mov.comprobante || "";
    const interviene = $("editarMovInterviene");
    if (mov.interviene && !Array.from(interviene.options).some((o) => o.value === mov.interviene)) {
        const opcion = document.createElement("option");
        opcion.value = mov.interviene;
        opcion.textContent = mov.interviene;
        interviene.appendChild(opcion);
    }
    interviene.value = mov.interviene || "";
    $("editarMovObs").value = mov.observaciones || "";
    $("editorMovInfo").textContent =
        `Corrigiendo: ${mov.tipo} · ${fechaCorta(mov.fecha)} · ${mov.categoria} · $${Number(mov.monto).toLocaleString("es-AR", {minimumFractionDigits: 2})}${mov.comprobante ? " · " + mov.comprobante : ""}`;
    $("editorMovimiento").hidden = false;
    $("resultadosMovimientos").hidden = true;
    document.querySelector("#formEditarMovimiento button[type=submit]")?.focus();
}
let timerBusquedaMov = null;
async function buscarMovimientosEditables() {
    const caja = $("resultadosMovimientos");
    const q = $("buscarMovimiento").value.trim();
    const clave = document.querySelector("#formEditarMovimiento .clave-input")?.value.trim() || "";
    if (q.length < 2) { caja.hidden = true; caja.innerHTML = ""; return; }
    if (!clave) {
        caja.innerHTML = `<button type="button" disabled>Escribí la clave de sede para buscar.</button>`;
        caja.hidden = false;
        return;
    }
    try {
        const resultado = await pedirJsonpParams(new URLSearchParams({
            editar_buscar_mov: "1", clave, q,
        }));
        if (!resultado || !resultado.ok) {
            mostrarEstado(`❌ No se pudo buscar: ${(resultado && resultado.error) || "sin respuesta del conector"}.`, "error");
            caja.hidden = true;
            return;
        }
        const lista = resultado.resultados || [];
        caja.innerHTML = "";
        if (!lista.length) {
            caja.innerHTML = `<button type="button" disabled>Sin movimientos para “${q}”.</button>`;
        } else {
            lista.forEach((mov) => {
                const boton = document.createElement("button");
                boton.type = "button";
                boton.dataset.mov = JSON.stringify(mov);
                boton.innerHTML = `#${mov.id} · ${mov.tipo} · ${mov.concepto}` +
                    `<span class="sub">${fechaCorta(mov.fecha)} · ${mov.categoria} · $${Number(mov.monto).toLocaleString("es-AR", {minimumFractionDigits: 2})}${mov.comprobante ? " · " + mov.comprobante : ""}</span>`;
                caja.appendChild(boton);
            });
        }
        caja.hidden = false;
    } catch (error) {
        mostrarEstado("No se pudo buscar (¿sin conexión?). Probá de nuevo.", "error");
    }
}
$("buscarMovimiento").addEventListener("input", () => {
    clearTimeout(timerBusquedaMov);
    timerBusquedaMov = setTimeout(buscarMovimientosEditables, 350);
});
$("resultadosMovimientos").addEventListener("pointerdown", (evento) => {
    const boton = evento.target.closest("button[data-mov]");
    if (!boton) return;
    evento.preventDefault();
    try { abrirEditorMovimiento(JSON.parse(boton.dataset.mov)); } catch (e) { /* noop */ }
});
$("formEditarMovimiento").addEventListener("submit", async (evento) => {
    evento.preventDefault();
    if (!evento.target.checkValidity()) { evento.target.reportValidity(); return; }
    if (await enviarFormulario(evento.target)) {
        mostrarEstado("✅ Movimiento corregido. Volvé a buscar para seguir editando.", "ok");
        $("editorMovimiento").hidden = true;
        $("resultadosMovimientos").hidden = true;
    }
});
$("btnAnularMov").addEventListener("click", async () => {
    const id = $("editarMovId").value;
    if (!id) return;
    const info = $("editorMovInfo").textContent;
    if (!window.confirm(`¿Anular este movimiento?\n\n${info}\n\nQueda como “Anulado” en el historial y deja de sumar en balances y reportes. No se borra.`)) return;
    const clave = claveCompleta($("formEditarMovimiento"));
    if (!clave) { mostrarEstado("Escribí la clave de sede.", "error"); return; }
    const boton = $("btnAnularMov");
    boton.disabled = true;
    try {
        const resultado = await pedirJsonpParams(new URLSearchParams({
            tipo_form: "movimiento_editar", accion: "anular", id, clave,
        }));
        if (resultado && resultado.ok) {
            mostrarEstado("✅ Movimiento anulado. Ya no suma en balances ni en reportes.", "ok");
            $("editorMovimiento").hidden = true;
        } else {
            mostrarEstado(`❌ No se pudo anular: ${(resultado && resultado.error) || "sin respuesta del conector"}.`, "error");
        }
    } catch (error) {
        mostrarEstado("No se pudo enviar (¿sin conexión?). Probá de nuevo.", "error");
    } finally { boton.disabled = false; }
});

$("formMovimiento").addEventListener("submit", async (evento) => {
    evento.preventDefault();
    if (!evento.target.checkValidity()) { evento.target.reportValidity(); return; }
    if (await enviarFormulario(evento.target)) {
        $("movConcepto").value = ""; $("movMonto").value = "";
        $("movComprobante").value = ""; $("movObs").value = "";
        mostrarEstado("✅ Movimiento guardado. Podés seguir cargando.", "ok");
    }
});

/* ---------- Inicio ---------- */
(function iniciar() {
    const aviso = $("avisoConfig");
    if (!CONFIG.endpoint) {
        aviso.textContent = "Falta conectar con la planilla (una sola vez): seguí los pasos de “¿Cómo se conecta…?” abajo. Mientras tanto no se guarda nada.";
    } else { aviso.hidden = true; }
    const ahora = new Date();
    const paramsUrl = new URLSearchParams(location.search);
    if (paramsUrl.get("socio")) {
        seleccionPendiente = {
            socio: paramsUrl.get("socio"),
            mes: paramsUrl.get("mes") || "",
            cantidad: paramsUrl.get("cantidad") || "",
            concepto: paramsUrl.get("concepto") || "",
        };
    }
    $("cuotaFecha").value = hoyISO(); $("movFecha").value = hoyISO();
    $("mesInicio").value = `${ahora.getFullYear()}-${String(ahora.getMonth() + 1).padStart(2, "0")}`;
    $("cantidadMeses").value = "1";
    $("cuotaMonto").value = "2000";
    aplicarConceptoCuota();
    cargarSocios().then(() => aplicarSeleccionPendiente()).catch(() => {});
    const claveGuardada = localStorage.getItem(CONFIG.claveRecordarKey) || "";
    if (claveGuardada && CONFIG.endpoint) {
        cargarSociosProtegidos(claveGuardada).then(() => refrescarBusqueda()).catch(() => {});
        cargarCobradoresProtegidos(claveGuardada).catch(() => {});
    }
})();
