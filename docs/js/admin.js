/* Administracion movil del Centro: carga cuotas e ingresos/egresos en el Google Sheet.
   Backend gratis: Google Apps Script (apps_script/Codigo.gs) desplegado como aplicacion web.
   Pegar abajo la URL de implementacion (termina en /exec). Mientras este vacia,
   el formulario valida localmente pero NO guarda nada. */
"use strict";
const CONFIG = {
    endpoint: "https://script.google.com/macros/s/AKfycbyeLGxr9QlL-0-Ti1BLLnLhVCx2SyhIMVnGa5uwxl1kACTjOBTrmWtZA5I9iAFoEyDklA/exec", //borra endpoint vacío. URL de implementacion de Apps Script (protegida por CLAVE_ADMIN en el Sheet)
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
    $("tabCuota").classList.toggle("activa", esCuota);
    $("tabMovimiento").classList.toggle("activa", !esCuota);
    $("tabCuota").setAttribute("aria-selected", String(esCuota));
    $("tabMovimiento").setAttribute("aria-selected", String(!esCuota));
}
$("tabCuota").addEventListener("click", () => mostrarFormulario(true));
$("tabMovimiento").addEventListener("click", () => mostrarFormulario(false));
$("tabIngreso").addEventListener("click", () => {
    $("movTipo").value = "Ingreso";
    $("tabIngreso").classList.add("activa"); $("tabEgreso").classList.remove("activa");
});
$("tabEgreso").addEventListener("click", () => {
    $("movTipo").value = "Egreso";
    $("tabEgreso").classList.add("activa"); $("tabIngreso").classList.remove("activa");
});

/* ---------- Defaults y autocompletado de socio ---------- */
let sociosPorNro = new Map();
function armarOpcionesMes() {
    const select = $("cuotaMes");
    MESES.forEach((nombre, i) => {
        const opcion = document.createElement("option");
        opcion.value = String(i + 1); opcion.textContent = nombre;
        select.appendChild(opcion);
    });
}
function actualizarPeriodo() {
    const mes = Number($("cuotaMes").value || new Date().getMonth() + 1);
    const anio = $("cuotaAnio").value || new Date().getFullYear();
    $("cuotaPeriodo").value = `${MESES[mes - 1]} ${anio}`;
}
async function cargarSocios() {
    try {
        const respuesta = await fetch("datos.json", {cache: "no-cache"});
        if (!respuesta.ok) throw new Error("datos.json");
        const datos = await respuesta.json();
        const lista = $("sociosLista");
        (datos.consulta || []).forEach((socio) => {
            const texto = `${socio.nro_socio}`.trim();
            if (!texto) return;
            sociosPorNro.set(texto, socio);
            const opcion = document.createElement("option");
            opcion.value = texto;
            opcion.label = `Socio N° ${texto} — ${socio.primer_nombre || ""}`;
            lista.appendChild(opcion);
        });
    } catch (error) { /* sin lista: se puede cargar igual escribiendo el numero */ }
}
function resolverSocio(texto) {
    const limpio = String(texto || "").trim();
    if (sociosPorNro.has(limpio)) return sociosPorNro.get(limpio);
    const porDigitos = limpio.replace(/\D/g, "");
    return sociosPorNro.get(porDigitos) || null;
}
$("socioBusqueda").addEventListener("input", (evento) => {
    const socio = resolverSocio(evento.target.value);
    $("socioNro").value = socio ? String(socio.nro_socio) : "";
    $("socioSeleccionado").textContent = socio ? `Socio N° ${socio.nro_socio} — ${socio.primer_nombre}` : "";
});
$("cuotaTipoConcepto").addEventListener("change", (evento) => {
    const monto = evento.target.selectedOptions[0]?.dataset.monto;
    if (monto) $("cuotaMonto").value = monto;
});
$("cuotaMes").addEventListener("change", actualizarPeriodo);
$("cuotaAnio").addEventListener("input", actualizarPeriodo);

/* ---------- Envio ---------- */
function mostrarEstado(texto, tipo) {
    const caja = $("estadoEnvio");
    caja.textContent = texto;
    caja.className = `estado-envio ${tipo || ""}`;
}
/* Apps Script no manda cabeceras CORS: se envia por JSONP (<script>) para poder
   leer la respuesta real {ok:true} o {ok:false, error:"..."} del conector. */
function enviarPorJsonp(form, clave) {
    return new Promise((resolve, reject) => {
        const nombreCallback = `centroCb${Date.now()}`;
        const script = document.createElement("script");
        const limpiar = () => { delete window[nombreCallback]; script.remove(); };
        const timer = setTimeout(() => { limpiar(); reject(new Error("timeout")); }, 25000);
        window[nombreCallback] = (resultado) => { clearTimeout(timer); limpiar(); resolve(resultado); };
        script.onerror = () => { clearTimeout(timer); limpiar(); reject(new Error("error de red")); };
        const params = new URLSearchParams(new FormData(form));
        params.set("clave", clave);
        params.set("callback", nombreCallback);
        script.src = `${CONFIG.endpoint}?${params.toString()}`;
        document.body.appendChild(script);
    });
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
    const socio = resolverSocio($("socioBusqueda").value);
    if (!socio) { mostrarEstado("Elegí un socio de la lista (buscá por número o nombre).", "error"); return; }
    if (!evento.target.checkValidity()) { evento.target.reportValidity(); return; }
    if (await enviarFormulario(evento.target)) {
        $("cuotaRecibo").value = ""; $("cuotaObs").value = "";
        mostrarEstado("✅ Cuota guardada. Podés seguir cargando.", "ok");
    }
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
    $("cuotaFecha").value = hoyISO(); $("movFecha").value = hoyISO();
    armarOpcionesMes();
    $("cuotaMes").value = String(ahora.getMonth() + 1);
    $("cuotaAnio").value = String(ahora.getFullYear());
    actualizarPeriodo();
    $("cuotaMonto").value = "2000";
    cargarSocios();
})();
