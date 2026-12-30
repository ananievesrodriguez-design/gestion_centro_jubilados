/* Administracion movil del Centro: carga cuotas e ingresos/egresos en el Google Sheet.
   Backend gratis: Google Apps Script (apps_script/Codigo.gs) desplegado como aplicacion web.
   Pegar abajo la URL de implementacion (termina en /exec). Mientras este vacia,
   el formulario valida localmente pero NO guarda nada. */
"use strict";
const CONFIG = {
    endpoint: "https://script.google.com/macros/s/AKfycbzfU_BxUU7tgeovBkrq23Iy5Ue4DlDUQv9TfSUrFQaTbNr08X5S_AGiQc-9ZLdRgJcx/exec", // URL de implementacion de Apps Script v2 (protegida por CLAVE_ADMIN en el Sheet)
    // credenciales en window.CentroAcceso (js/acceso.js)
};
const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
               "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const $ = (id) => document.getElementById(id);
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => (
    {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const hoyISO = () => {
    const f = new Date();
    return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, "0")}-${String(f.getDate()).padStart(2, "0")}`;
};

/* Ingreso unico del panel (#usuarioGlobal + #claveGlobal): ver js/acceso.js. */
function claveGlobal() {
    return $("claveGlobal")?.value.trim() || "";
}
function usuarioGlobal() {
    return $("usuarioGlobal")?.value.trim() || "";
}
function recordarClaveSegunCheck() {
    window.CentroAcceso.guardar(
        usuarioGlobal(), claveGlobal(),
        !!$("claveRecordarGlobal")?.checked);
}
function sincronizarClaveGlobal() {
    window.CentroAcceso.sincronizar(["usuarioGlobal", "claveGlobal"]);
    const tarjeta = $("tarjetaIngreso");
    if (tarjeta) tarjeta.hidden = window.CentroAcceso.estaLogueado();
}
async function alCambiarClaveGlobal() {
    const clave = claveGlobal();
    recordarClaveSegunCheck();
    sincronizarClaveGlobal();
    if (!clave) return;
    if (cobroPendienteMatriz) {
        const idPendiente = cobroPendienteMatriz;
        cobroPendienteMatriz = null;
        if (String(idPendiente).startsWith("socio:")) {
            const [nroSocio, mesAnio] = String(idPendiente).slice("socio:".length).split("|");
            abrirCobroDeMatrizPorSocioMes(nroSocio, mesAnio);
            return;
        }
        abrirCobroDesdeMatriz(idPendiente);
        return;
    }
    try { await cargarSociosProtegidos(clave); refrescarBusqueda(); } catch (e) { /* sigue la lista publica */ }
    cargarCobradoresProtegidos(clave).catch(() => {});
    cargarNovedadesPanel(clave).catch(() => {});
    cargarConfigPanel(clave).catch(() => {});
}

/* ---------- Menú del panel (estilo portal) + pantalla de inicio ---------- */
const SECCIONES_PANEL = ["Inicio", "Cuota", "Movimiento", "Editar", "Socios", "Novedades", "Config"];
const FORMULARIOS_PANEL = {
    Inicio: "seccionInicio", Cuota: "formCuota", Movimiento: "formMovimiento",
    Editar: "formEditar", Socios: "formSocios", Novedades: "formNovedades", Config: "formConfig",
};
const BOTONES_PANEL = {
    Inicio: "tabInicio", Cuota: "tabCuota", Movimiento: "tabMovimiento",
    Editar: "tabEditar", Socios: "tabSocios", Novedades: "tabNovedades", Config: "tabConfig",
};
function mostrarSeccion(nombre) {
    SECCIONES_PANEL.forEach((seccion) => {
        const form = $(FORMULARIOS_PANEL[seccion]);
        if (form) form.hidden = seccion !== nombre;
        const boton = $(BOTONES_PANEL[seccion]);
        if (boton) {
            boton.classList.toggle("activa", seccion === nombre);
            boton.setAttribute("aria-selected", String(seccion === nombre));
        }
    });
    // La corrección y el listado viven dentro de la sección Caja
    const corregirMov = $("formEditarMovimiento");
    if (corregirMov) corregirMov.hidden = nombre !== "Movimiento";
    const panelCaja = $("panelCaja");
    if (panelCaja) panelCaja.hidden = nombre !== "Movimiento";
    if (nombre === "Movimiento") cargarListadoCaja();
    if (nombre === "Editar") $("buscarCobro").focus();
    if (nombre === "Socios") $("buscarSocioPanel")?.focus();
    if (nombre === "Novedades") cargarNovedadesPanel(claveGlobal()).catch(() => {});
    if (nombre === "Config") cargarConfigPanel(claveGlobal()).catch(() => {});
    mostrarEstado("", "");
    window.scrollTo({top: 0, behavior: "smooth"});
}
function mostrarFormulario(esCuota) { mostrarSeccion(esCuota ? "Cuota" : "Movimiento"); }
function mostrarEditar() { mostrarSeccion("Editar"); }
$("tabInicio").addEventListener("click", () => mostrarSeccion("Inicio"));
$("tabCuota").addEventListener("click", () => mostrarSeccion("Cuota"));
$("tabMovimiento").addEventListener("click", () => mostrarSeccion("Movimiento"));
$("tabEditar").addEventListener("click", () => mostrarSeccion("Editar"));
$("tabSocios").addEventListener("click", () => mostrarSeccion("Socios"));
$("tabNovedades").addEventListener("click", () => mostrarSeccion("Novedades"));
$("tabConfig").addEventListener("click", () => mostrarSeccion("Config"));
document.querySelectorAll("[data-ir]").forEach((btn) => {
    btn.addEventListener("click", () => mostrarSeccion(btn.dataset.ir));
});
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
    const clave = claveGlobal();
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
$("claveGlobal").addEventListener("change", alCambiarClaveGlobal);
$("claveGlobal").addEventListener("blur", alCambiarClaveGlobal);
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
    params.set("usuario", usuarioGlobal());
    return pedirJsonpParams(params);
}
async function enviarFormulario(form) {
    recordarClaveSegunCheck();
    const clave = claveGlobal();
    if (!clave) { mostrarEstado("Escribí la clave de sede (arriba de todo, una sola vez).", "error"); return false; }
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
            mostrarEstado("✅ Listo, quedó guardado. Podés seguir cargando.", "ok");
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
        const clave = claveGlobal();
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
        const vista = $("vistaPreviaPeriodo").textContent.trim();
        mostrarEstado(`✅ Listo: cuota de ${nombreVisibleDe(socio)} guardada (${vista}). Ya podés cargar otra o volver a la matriz.`, "ok");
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
    $("btnAnular").disabled = String(cobro.estado || "").toUpperCase() === "ANULADO";
    document.querySelector("#formEditar button[type=submit]")?.focus();
}
let cobroPendienteMatriz = null;
async function abrirCobroDesdeMatriz(id) {
    mostrarSeccion("Editar");
    const clave = claveGlobal();
    if (!clave) {
        cobroPendienteMatriz = String(id);
        mostrarEstado("Escribí la clave de sede (arriba) para abrir este cobro.", "error");
        return;
    }
    try {
        const resultado = await pedirJsonpParams(new URLSearchParams({
            editar_buscar: "1", clave, q: String(id),
        }));
        if (!resultado || !resultado.ok) {
            mostrarEstado(`❌ No se pudo abrir el cobro: ${(resultado && resultado.error) || "sin respuesta del conector"}.`, "error");
            return;
        }
        const cobro = (resultado.resultados || []).find((c) => String(c.id) === String(id));
        if (!cobro) {
            mostrarEstado("Ese cobro ya no existe en la planilla.", "error");
            return;
        }
        abrirEditor(cobro);
        mostrarEstado(`Editando el cobro de ${cobro.socio_nombre} (${cobro.periodo}). Tocá Guardar corrección o Anular.`, "");
    } catch (error) {
        mostrarEstado("No se pudo conectar (¿sin conexión?). Probá de nuevo.", "error");
    }
}
let timerBusquedaEditar = null;
async function buscarCobros() {
    const caja = $("resultadosBuscar");
    const q = $("buscarCobro").value.trim();
    const clave = claveGlobal();
    if (q.length < 2) { caja.hidden = true; caja.innerHTML = ""; return; }
    if (!clave) {
        caja.innerHTML = `<button type="button" disabled>Escribí usuario y contraseña (arriba) para buscar.</button>`;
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
        mostrarEstado("✅ Pago corregido y guardado.", "ok");
        $("editorCuota").hidden = true;
        $("resultadosBuscar").hidden = true;
    }
});
$("btnAnular").addEventListener("click", async () => {
    const id = $("editarId").value;
    if (!id) return;
    const info = $("editorInfo").textContent;
    if (!window.confirm(`¿Anular este cobro?\n\n${info}\n\nEl cobro queda como ANULADO y deja de sumar en el balance y la matriz. No se borra el historial.`)) return;
    const clave = claveGlobal();
    if (!clave) { mostrarEstado("Escribí la clave de sede.", "error"); return; }
    const boton = $("btnAnular");
    boton.disabled = true;
    try {
        const resultado = await pedirJsonpParams(new URLSearchParams({
            tipo_form: "cuota_editar", accion: "anular", id, clave,
        }));
        if (resultado && resultado.ok) {
            mostrarEstado("✅ Pago anulado: ya no cuenta en la matriz ni en los balances.", "ok");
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
/* ---------- Listado de Caja (Libro Diario con acciones) ---------- */
let listadoCajaCache = [];
async function cargarListadoCaja() {
    const cuerpo = $("tablaCajaMovimientos");
    if (!cuerpo) return;
    sincronizarClaveGlobal();
    const clave = claveGlobal();
    if (!clave) {
        cuerpo.innerHTML = `<tr><td colspan="6">Escribí usuario y contraseña arriba para ver los movimientos.</td></tr>`;
        return;
    }
    cuerpo.innerHTML = `<tr><td colspan="6">Cargando movimientos…</td></tr>`;
    const avisoUsuario = window.CentroAcceso.leerUsuario();
    if (avisoUsuario && avisoUsuario.toLowerCase() !== "admin") {
        mostrarEstado(`Aviso: el usuario recordado es “${avisoUsuario}”. Si el script espera otro usuario, vas a ver “Usuario o clave incorrectos”.`, "error");
    }
    try {
        const params = window.CentroAcceso.aplicarA(new URLSearchParams({
            movimientos_listar: "1", limite: "100",
        }));
        const resultado = await pedirJsonpParams(params);
        if (!resultado || !resultado.ok) {
            const detalle = (resultado && resultado.error) || "sin respuesta del conector";
            mostrarEstado(`❌ No se pudo cargar Caja: ${detalle}.`, "error");
            cuerpo.innerHTML = `<tr><td colspan="6">No se pudieron cargar los movimientos (${esc(detalle)}).</td></tr>`;
            return;
        }
        listadoCajaCache = resultado.resultados || [];
        renderizarListadoCaja();
        $("cajaTotalTexto").textContent =
            `Mostrando ${listadoCajaCache.length} de ${resultado.total} movimientos (más recientes primero).`;
    } catch (error) {
        mostrarEstado("No se pudo conectar (¿sin conexión?). Probá de nuevo.", "error");
        cuerpo.innerHTML = `<tr><td colspan="6">Sin conexión.</td></tr>`;
    }
}
function renderizarListadoCaja() {
    const cuerpo = $("tablaCajaMovimientos");
    if (!listadoCajaCache.length) {
        cuerpo.innerHTML = `<tr><td colspan="6">Todavía no hay movimientos cargados.</td></tr>`;
        return;
    }
    cuerpo.innerHTML = listadoCajaCache.map((mov) => {
        const anulado = String(mov.tipo || "").toLowerCase() === "anulado";
        const claseBadge = anulado ? "anulado" : (mov.tipo === "Ingreso" ? "ingreso" : "egreso");
        const dinero = (n) => "$" + Number(n || 0).toLocaleString("es-AR", {minimumFractionDigits: 2});
        return `<tr class="${anulado ? "anulado" : ""}">
            <td>${esc(fechaCorta(mov.fecha))}</td>
            <td><span class="badge-tipo ${claseBadge}">${esc(mov.tipo)}</span></td>
            <td><strong>${esc(mov.concepto)}</strong><br><small>${esc(mov.categoria)}${mov.comprobante ? " · " + esc(mov.comprobante) : ""}</small></td>
            <td class="num">${mov.tipo === "Ingreso" ? dinero(mov.monto) : "-"}</td>
            <td class="num">${mov.tipo === "Egreso" ? dinero(mov.monto) : "-"}</td>
            <td>
                <button type="button" class="btn-fila" data-accion="editar" data-id="${mov.id}" ${anulado ? "disabled" : ""}>✏️ Modificar</button>
                <button type="button" class="btn-fila peligro" data-accion="anular" data-id="${mov.id}" ${anulado ? "disabled" : ""}>🚫 Anular</button>
            </td></tr>`;
    }).join("");
}
$("tablaCajaMovimientos").addEventListener("click", async (evento) => {
    const boton = evento.target.closest("button[data-accion]");
    if (!boton || boton.disabled) return;
    const mov = listadoCajaCache.find((m) => String(m.id) === boton.dataset.id);
    if (!mov) return;
    if (boton.dataset.accion === "editar") {
        abrirEditorMovimiento(mov);
        $("editorMovimiento").scrollIntoView({behavior: "smooth", block: "start"});
    } else if (boton.dataset.accion === "anular") {
        await anularMovimientoDesdeListado(mov);
    }
});
$("btnAgregarMov").addEventListener("click", () => {
    $("formMovimiento").scrollIntoView({behavior: "smooth", block: "start"});
    $("movConcepto").focus();
});
async function anularMovimientoDesdeListado(mov) {
    if (!window.confirm(`¿Anular este movimiento?\n\n${mov.tipo} · ${fechaCorta(mov.fecha)} · ${mov.concepto} · $${Number(mov.monto).toLocaleString("es-AR", {minimumFractionDigits: 2})}\n\nQueda como “Anulado” y deja de sumar en balances y reportes.`)) return;
    const clave = claveGlobal();
    if (!clave) { mostrarEstado("Escribí usuario y contraseña (arriba).", "error"); return; }
    try {
        const params = window.CentroAcceso.aplicarA(new URLSearchParams({
            tipo_form: "movimiento_editar", accion: "anular", id: String(mov.id),
        }));
        const resultado = await pedirJsonpParams(params);
        if (resultado && resultado.ok) {
            mostrarEstado("✅ Movimiento anulado.", "ok");
            cargarListadoCaja();
        } else {
            mostrarEstado(`❌ No se pudo anular: ${(resultado && resultado.error) || "sin respuesta del conector"}.`, "error");
        }
    } catch (error) {
        mostrarEstado("No se pudo enviar (¿sin conexión?). Probá de nuevo.", "error");
    }
}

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
    const clave = claveGlobal();
    if (q.length < 2) { caja.hidden = true; caja.innerHTML = ""; return; }
    if (!clave) {
        caja.innerHTML = `<button type="button" disabled>Escribí usuario y contraseña (arriba) para buscar.</button>`;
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
        mostrarEstado("✅ Movimiento corregido.", "ok"); cargarListadoCaja();
        $("editorMovimiento").hidden = true;
        $("resultadosMovimientos").hidden = true;
    }
});
$("btnAnularMov").addEventListener("click", async () => {
    const id = $("editarMovId").value;
    if (!id) return;
    const info = $("editorMovInfo").textContent;
    if (!window.confirm(`¿Anular este movimiento?\n\n${info}\n\nQueda como “Anulado” en el historial y deja de sumar en balances y reportes. No se borra.`)) return;
    const clave = claveGlobal();
    if (!clave) { mostrarEstado("Escribí la clave de sede.", "error"); return; }
    const boton = $("btnAnularMov");
    boton.disabled = true;
    try {
        const resultado = await pedirJsonpParams(new URLSearchParams({
            tipo_form: "movimiento_editar", accion: "anular", id, clave,
        }));
        if (resultado && resultado.ok) {
            mostrarEstado("✅ Movimiento anulado: ya no cuenta en los balances.", "ok"); cargarListadoCaja();
            $("editorMovimiento").hidden = true;
        } else {
            mostrarEstado(`❌ No se pudo anular: ${(resultado && resultado.error) || "sin respuesta del conector"}.`, "error");
        }
    } catch (error) {
        mostrarEstado("No se pudo enviar (¿sin conexión?). Probá de nuevo.", "error");
    } finally { boton.disabled = false; }
});

/* ---------- Socios: alta, edición y baja ---------- */
let timerBusquedaSocioPanel = null;
async function buscarSociosPanel() {
    const caja = $("resultadosSociosPanel");
    const q = $("buscarSocioPanel").value.trim();
    const clave = claveGlobal();
    if (q.length < 2) { caja.hidden = true; caja.innerHTML = ""; return; }
    if (!clave) {
        caja.innerHTML = `<button type="button" disabled>Escribí la clave de sede (arriba) para buscar.</button>`;
        caja.hidden = false;
        return;
    }
    try {
        const resultado = await pedirJsonpParams(new URLSearchParams({socios_buscar: "1", clave, q}));
        if (!resultado || !resultado.ok) {
            mostrarEstado(`❌ No se pudo buscar: ${(resultado && resultado.error) || "sin respuesta del conector"}.`, "error");
            caja.hidden = true;
            return;
        }
        const lista = resultado.resultados || [];
        caja.innerHTML = "";
        if (!lista.length) {
            caja.innerHTML = `<button type="button" disabled>Sin socios para “${q}”.</button>`;
        } else {
            lista.forEach((socio) => {
                const boton = document.createElement("button");
                boton.type = "button";
                boton.dataset.socio = JSON.stringify(socio);
                boton.innerHTML = `Socio N° ${socio.nro_socio} — ${socio.nombre}` +
                    `<span class="sub">DNI ${socio.dni} · ${socio.estado}</span>`;
                caja.appendChild(boton);
            });
        }
        caja.hidden = false;
    } catch (error) {
        mostrarEstado("No se pudo buscar (¿sin conexión?). Probá de nuevo.", "error");
    }
}
$("buscarSocioPanel").addEventListener("input", () => {
    clearTimeout(timerBusquedaSocioPanel);
    timerBusquedaSocioPanel = setTimeout(buscarSociosPanel, 350);
});
$("resultadosSociosPanel").addEventListener("pointerdown", (evento) => {
    const boton = evento.target.closest("button[data-socio]");
    if (!boton) return;
    evento.preventDefault();
    try { abrirEditorSocio(JSON.parse(boton.dataset.socio)); } catch (e) { /* noop */ }
});
function abrirEditorSocio(socio) {
    $("socioAccion").value = "editar";
    $("socioIdForm").value = String(socio.id);
    $("socioApellido").value = socio.apellido || "";
    $("socioNombre").value = socio.primer_nombre || "";
    $("socioDni").value = socio.dni || "";
    $("socioEstado").value = socio.estado || "Activo";
    $("socioFnacimiento").value = socio.fecha_nacimiento || "";
    $("socioFingreso").value = socio.fecha_ingreso || "";
    $("socioTelefono").value = socio.telefono || "";
    $("socioEmail").value = socio.email || "";
    $("socioDireccion").value = socio.direccion || "";
    $("socioObs").value = socio.observaciones || "";
    $("editorSocioInfo").textContent =
        `Editando: Socio N° ${socio.nro_socio} — ${socio.nombre} (DNI ${socio.dni}).`;
    $("btnGuardarSocio").textContent = "👥 Guardar cambios del socio";
    $("btnBajarSocio").hidden = false;
    $("editorSocio").hidden = false;
    $("resultadosSociosPanel").hidden = true;
}
function nuevoSocioEnPanel() {
    $("socioAccion").value = "alta";
    $("socioIdForm").value = "";
    ["socioApellido", "socioNombre", "socioDni", "socioTelefono", "socioEmail", "socioDireccion", "socioObs"]
        .forEach((id) => { $(id).value = ""; });
    $("socioEstado").value = "Activo";
    $("socioFnacimiento").value = "";
    $("socioFingreso").value = hoyISO();
    $("editorSocioInfo").textContent = "Alta de socio nuevo. El número de socio se asigna solo.";
    $("btnGuardarSocio").textContent = "👥 Dar de alta socio";
    $("btnBajarSocio").hidden = true;
    $("editorSocio").hidden = false;
    $("socioApellido").focus();
}
$("btnNuevoSocio").addEventListener("click", nuevoSocioEnPanel);
$("heroSociosAlta")?.addEventListener("click", nuevoSocioEnPanel);
$("formSocios").addEventListener("submit", async (evento) => {
    evento.preventDefault();
    if (!evento.target.checkValidity()) { evento.target.reportValidity(); return; }
    if (await enviarFormulario(evento.target)) {
        const accion = $("socioAccion").value;
        mostrarEstado(accion === "editar"
            ? "✅ Socio actualizado. Ya se puede cobrar su cuota."
            : "✅ Socio dado de alta. Ya se puede cobrar su cuota.", "ok");
        if (accion === "alta") {
            ["socioApellido", "socioNombre", "socioDni", "socioTelefono", "socioEmail", "socioDireccion", "socioObs"]
                .forEach((id) => { $(id).value = ""; });
        }
        cargarSocios().catch(() => {});
    }
});
$("btnBajarSocio").addEventListener("click", async () => {
    const id = $("socioIdForm").value;
    if (!id) return;
    const info = $("editorSocioInfo").textContent;
    if (!window.confirm(`¿Dar de baja a este socio?\n\n${info}\n\nSi tiene cobros cargados, queda como Baja y conserva su historial. Si no tiene movimientos, se elimina la fila.`)) return;
    const clave = claveGlobal();
    if (!clave) { mostrarEstado("Escribí usuario y contraseña (arriba).", "error"); return; }
    const boton = $("btnBajarSocio");
    boton.disabled = true;
    try {
        const resultado = await pedirJsonpParams(new URLSearchParams({
            tipo_form: "socio_guardar", accion: "bajar", id, clave,
        }));
        if (resultado && resultado.ok) {
            mostrarEstado(resultado.modo === "baja"
                ? "✅ Socio dado de baja (conserva su historial de cobros)."
                : "✅ Socio eliminado (no tenía movimientos).", "ok");
            $("editorSocio").hidden = true;
            cargarSocios().catch(() => {});
        } else {
            mostrarEstado(`❌ No se pudo dar de baja: ${(resultado && resultado.error) || "sin respuesta del conector"}.`, "error");
        }
    } catch (error) {
        mostrarEstado("No se pudo enviar (¿sin conexión?). Probá de nuevo.", "error");
    } finally { boton.disabled = false; }
});

/* ---------- Novedades para el portal ---------- */
let promesaNovedadesPanel = null;
let claveNovedadesPanel = "";
let novedadesCache = [];
async function cargarNovedadesPanel(clave) {
    if (!clave || !CONFIG.endpoint) return false;
    if (claveNovedadesPanel === clave && promesaNovedadesPanel) return promesaNovedadesPanel;
    promesaNovedadesPanel = (async () => {
        const resultado = await pedirJsonpParams(new URLSearchParams({novedades_buscar: "1", clave}));
        if (!resultado || !resultado.ok) throw new Error((resultado && resultado.error) || "sin respuesta");
        novedadesCache = resultado.resultados || [];
        claveNovedadesPanel = clave;
        mostrarNovedadesPanel($("buscarNovedad")?.value || "");
        return true;
    })();
    try { return await promesaNovedadesPanel; }
    catch (error) { promesaNovedadesPanel = null; throw error; }
}
function mostrarNovedadesPanel(filtro) {
    const caja = $("resultadosNovedades");
    if (!caja) return;
    const consulta = normalizarTexto(filtro);
    const lista = novedadesCache.filter((n) => !consulta ||
        normalizarTexto(n.titulo).includes(consulta));
    caja.innerHTML = "";
    if (!novedadesCache.length) {
        caja.innerHTML = `<button type="button" disabled>Sin novedades cargadas todavía. Tocá “Nueva novedad”.</button>`;
    } else if (!lista.length) {
        caja.innerHTML = `<button type="button" disabled>Sin coincidencias.</button>`;
    } else {
        lista.slice(0, 15).forEach((novedad) => {
            const boton = document.createElement("button");
            boton.type = "button";
            boton.dataset.novedad = JSON.stringify(novedad);
            boton.innerHTML = `${novedad.activa ? "🟢" : "⚪"} ${novedad.titulo}` +
                `<span class="sub">${fechaCorta(novedad.fecha_publicacion)} · orden ${novedad.orden}</span>`;
            caja.appendChild(boton);
        });
    }
    caja.hidden = false;
}
$("buscarNovedad").addEventListener("input", (evento) => mostrarNovedadesPanel(evento.target.value));
$("resultadosNovedades").addEventListener("pointerdown", (evento) => {
    const boton = evento.target.closest("button[data-novedad]");
    if (!boton) return;
    evento.preventDefault();
    try { abrirEditorNovedad(JSON.parse(boton.dataset.novedad)); } catch (e) { /* noop */ }
});
function abrirEditorNovedad(novedad) {
    $("novedadAccion").value = "editar";
    $("novedadIdForm").value = String(novedad.id);
    $("novedadTitulo").value = novedad.titulo || "";
    $("novedadContenido").value = novedad.contenido || "";
    $("novedadImagen").value = novedad.imagen || "";
    $("novedadOrden").value = String(novedad.orden ?? 0);
    $("novedadActiva").checked = !!novedad.activa;
    $("editorNovedadInfo").textContent = `Editando: ${novedad.titulo} (${novedad.activa ? "visible" : "oculta"}).`;
    $("btnGuardarNovedad").textContent = "📰 Guardar cambios";
    $("btnEliminarNovedad").hidden = false;
    $("editorNovedad").hidden = false;
    $("resultadosNovedades").hidden = true;
}
function nuevaNovedadEnPanel() {
    $("novedadAccion").value = "alta";
    $("novedadIdForm").value = "";
    $("novedadTitulo").value = "";
    $("novedadContenido").value = "";
    $("novedadImagen").value = "";
    $("novedadOrden").value = "0";
    $("novedadActiva").checked = true;
    $("editorNovedadInfo").textContent = "Novedad nueva: al publicarla aparece en el portal de socios (arriba de todo si el orden es mayor).";
    $("btnGuardarNovedad").textContent = "📰 Publicar novedad";
    $("btnEliminarNovedad").hidden = true;
    $("editorNovedad").hidden = false;
    $("novedadTitulo").focus();
}
$("btnNuevaNovedad").addEventListener("click", nuevaNovedadEnPanel);
$("formNovedades").addEventListener("submit", async (evento) => {
    evento.preventDefault();
    if (!evento.target.checkValidity()) { evento.target.reportValidity(); return; }
    if (await enviarFormulario(evento.target)) {
        const accion = $("novedadAccion").value;
        mostrarEstado(accion === "editar"
            ? "✅ Novedad actualizada (recargá el portal para verla)."
            : "✅ Novedad publicada en el portal.", "ok");
        claveNovedadesPanel = "";
        promesaNovedadesPanel = null;
        cargarNovedadesPanel(claveGlobal()).catch(() => {});
    }
});
$("btnEliminarNovedad").addEventListener("click", async () => {
    const id = $("novedadIdForm").value;
    if (!id) return;
    if (!window.confirm("¿Eliminar esta novedad del portal? Esta acción no se puede deshacer.")) return;
    const clave = claveGlobal();
    if (!clave) { mostrarEstado("Escribí usuario y contraseña (arriba).", "error"); return; }
    const boton = $("btnEliminarNovedad");
    boton.disabled = true;
    try {
        const resultado = await pedirJsonpParams(new URLSearchParams({
            tipo_form: "novedad_guardar", accion: "eliminar", id, clave,
        }));
        if (resultado && resultado.ok) {
            mostrarEstado("✅ Novedad eliminada del portal.", "ok");
            $("editorNovedad").hidden = true;
            claveNovedadesPanel = "";
            promesaNovedadesPanel = null;
            cargarNovedadesPanel(claveGlobal()).catch(() => {});
        } else {
            mostrarEstado(`❌ No se pudo eliminar: ${(resultado && resultado.error) || "sin respuesta del conector"}.`, "error");
        }
    } catch (error) {
        mostrarEstado("No se pudo enviar (¿sin conexión?). Probá de nuevo.", "error");
    } finally { boton.disabled = false; }
});

/* ---------- Configuración anual (valores de cuota) ---------- */
let promesaConfigPanel = null;
let claveConfigPanel = "";
async function cargarConfigPanel(clave) {
    if (!clave || !CONFIG.endpoint) return false;
    if (claveConfigPanel === clave && promesaConfigPanel) return promesaConfigPanel;
    promesaConfigPanel = (async () => {
        const resultado = await pedirJsonpParams(new URLSearchParams({config_leer: "1", clave}));
        if (!resultado || !resultado.ok) throw new Error((resultado && resultado.error) || "sin respuesta");
        $("configMensual").value = resultado.valor_cuota_mensual ?? "";
        $("configAnualPromo").value = resultado.valor_anual_promocional ?? "";
        $("configAnualEstandar").value = resultado.valor_anual_estandar ?? "";
        $("configInscripcion").value = resultado.valor_inscripcion ?? "";
        claveConfigPanel = clave;
        return true;
    })();
    try { return await promesaConfigPanel; }
    catch (error) { promesaConfigPanel = null; throw error; }
}
$("btnRecargarConfig").addEventListener("click", async () => {
    claveConfigPanel = "";
    promesaConfigPanel = null;
    try {
        await cargarConfigPanel(claveGlobal());
        mostrarEstado("Valores actuales recargados.", "ok");
    } catch (error) {
        mostrarEstado("No se pudieron recargar (¿clave incorrecta o sin conexión?).", "error");
    }
});
$("formConfig").addEventListener("submit", async (evento) => {
    evento.preventDefault();
    if (!evento.target.checkValidity()) { evento.target.reportValidity(); return; }
    if (await enviarFormulario(evento.target)) {
        mostrarEstado("✅ Valores guardados para todo el año.", "ok");
    }
});

$("formMovimiento").addEventListener("submit", async (evento) => {
    evento.preventDefault();
    if (!evento.target.checkValidity()) { evento.target.reportValidity(); return; }
    if (await enviarFormulario(evento.target)) {
        $("movConcepto").value = ""; $("movMonto").value = "";
        $("movComprobante").value = ""; $("movObs").value = "";
        mostrarEstado("✅ Movimiento guardado en Caja.", "ok"); cargarListadoCaja();
    }
});

/* ---------- Abrir un cobro desde la matriz ----------
   Con ?editar=ID abre ese cobro directo. Con ?editarMes=1 (respaldo si el
   servidor aun no devuelve el ID) busca el cobro del socio para ese mes. */
async function abrirCobroDeMatrizPorSocioMes(nroSocio, mesAnio) {
    mostrarSeccion("Editar");
    const clave = claveGlobal();
    if (!clave) {
        mostrarEstado("Escribí la clave de sede (arriba) para abrir este cobro.", "error");
        return;
    }
    try {
        const resultado = await pedirJsonpParams(new URLSearchParams({
            editar_buscar: "1", clave, q: String(nroSocio),
        }));
        if (!resultado || !resultado.ok) {
            mostrarEstado(`❌ No se pudo abrir el cobro: ${(resultado && resultado.error) || "sin respuesta del conector"}.`, "error");
            return;
        }
        const m = String(mesAnio || "").match(/^(\d{4})-(\d{2})$/);
        const mesBuscado = m ? Number(m[2]) : null;
        const anioBuscado = m ? Number(m[1]) : null;
        const cobro = (resultado.resultados || []).find((c) =>
            String(c.nro_socio) === String(nroSocio) &&
            Number(c.mes) === mesBuscado && Number(c.anio) === anioBuscado);
        if (!cobro) {
            mostrarEstado("No encontré el cobro de ese mes para este socio. Buscalo en Editar cuota.", "error");
            return;
        }
        abrirEditor(cobro);
        mostrarEstado(`Editando el cobro de ${cobro.socio_nombre} (${cobro.periodo}). Tocá Guardar corrección o Anular.`, "");
    } catch (error) {
        mostrarEstado("No se pudo conectar (¿sin conexión?). Probá de nuevo.", "error");
    }
}

/* ---------- Inicio ---------- */
async function cargarLogoPanel() {
    try {
        const respuesta = await fetch("datos.json", {cache: "no-cache"});
        if (!respuesta.ok) return;
        const datos = await respuesta.json();
        const inst = datos.institucion || {};
        if (inst.nombre) $("brandAdmin").textContent = inst.nombre;
        if (inst.logo_url) {
            const logo = $("logoAdmin");
            logo.src = inst.logo_url;
            logo.hidden = false;
            logo.alt = `Logo de ${inst.nombre || "Centro de Jubilados"}`;
        }
    } catch (error) { /* el logo es solo decorativo */ }
}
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
    const editarIdUrl = paramsUrl.get("editar");
    const anioMatrizUrl = paramsUrl.get("anio");
    const editarMesUrl = paramsUrl.get("editarMes") === "1" && paramsUrl.get("socio");
    if (editarMesUrl) {
        const mesParam = paramsUrl.get("mes") || "";
        const socioParam = paramsUrl.get("socio");
        const hrefMatrizFb = `matriz.html${anioMatrizUrl ? `?anio=${anioMatrizUrl}` : ""}`;
        ["volverMatriz", "volverMatrizEditar"].forEach((id) => {
            const volver = $(id);
            if (volver) { volver.href = hrefMatrizFb; volver.hidden = false; }
        });
        if (claveGlobal() && !editarIdUrl) {
            abrirCobroDeMatrizPorSocioMes(socioParam, mesParam);
            cobroPendienteMatriz = null;
        } else if (!editarIdUrl) {
            cobroPendienteMatriz = `socio:${socioParam}|${mesParam}`;
        }
    }
    if (editarIdUrl) {
        cobroPendienteMatriz = editarIdUrl;
        const hrefMatriz = `matriz.html${anioMatrizUrl ? `?anio=${anioMatrizUrl}` : ""}`;
        ["volverMatriz", "volverMatrizEditar"].forEach((id) => {
            const volver = $(id);
            if (volver) { volver.href = hrefMatriz; volver.hidden = false; }
        });
    }
    // Abrir el cobro que viene de la matriz apenas haya clave disponible.
    if (editarIdUrl && claveGlobal()) {
        abrirCobroDesdeMatriz(editarIdUrl);
    }
    $("cuotaFecha").value = hoyISO(); $("movFecha").value = hoyISO();
    $("mesInicio").value = `${ahora.getFullYear()}-${String(ahora.getMonth() + 1).padStart(2, "0")}`;
    $("cantidadMeses").value = "1";
    $("cuotaMonto").value = "2000";
    aplicarConceptoCuota();
    sincronizarClaveGlobal();
    mostrarSeccion(editarIdUrl ? "Editar" : (window.CentroAcceso.estaLogueado() ? "Cuota" : "Inicio"));
    cargarLogoPanel();
    cargarSocios().then(() => aplicarSeleccionPendiente()).catch(() => {});
    const claveGuardada = window.CentroAcceso.leerClave();
    if (claveGuardada && CONFIG.endpoint) {
        const idPendiente = cobroPendienteMatriz;
        cobroPendienteMatriz = null;
        Promise.allSettled([
            cargarSociosProtegidos(claveGuardada),
            cargarCobradoresProtegidos(claveGuardada),
            cargarNovedadesPanel(claveGuardada),
            cargarConfigPanel(claveGuardada),
        ]).then(() => {
            if (idPendiente) abrirCobroDesdeMatriz(idPendiente);
        });
    }
})();
