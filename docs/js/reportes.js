/* Reportes y balance desde el celular: pide los totales al mismo conector de
   Apps Script (JSONP, con clave de sede) y dibuja el balance periodico. */
"use strict";
const CONFIG = {
    endpoint: "https://script.google.com/macros/s/AKfycbzfU_BxUU7tgeovBkrq23Iy5Ue4DlDUQv9TfSUrFQaTbNr08X5S_AGiQc-9ZLdRgJcx/exec",
    // credenciales en window.CentroAcceso (js/acceso.js)
};
const $ = (id) => document.getElementById(id);
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => (
    {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const dinero = (n) => new Intl.NumberFormat("es-AR", {
    style: "currency", currency: "ARS", minimumFractionDigits: 2,
}).format(Number(n) || 0);
const fechaTxt = (iso) => {
    const [a, m, d] = String(iso || "").split("-");
    return a && m && d ? `${d}/${m}/${a}` : (iso || "-");
};
const hoyISO = () => {
    const f = new Date();
    return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, "0")}-${String(f.getDate()).padStart(2, "0")}`;
};

function pedirJsonp(params) {
    return new Promise((resolve, reject) => {
        const nombreCallback = `centroCb${Date.now()}`;
        const script = document.createElement("script");
        const limpiar = () => { delete window[nombreCallback]; script.remove(); };
        const timer = setTimeout(() => { limpiar(); reject(new Error("timeout")); }, 30000);
        window[nombreCallback] = (resultado) => { clearTimeout(timer); limpiar(); resolve(resultado); };
        script.onerror = () => { clearTimeout(timer); limpiar(); reject(new Error("error de red")); };
        params.set("callback", nombreCallback);
        script.src = `${CONFIG.endpoint}?${params.toString()}`;
        document.body.appendChild(script);
    });
}

function mostrarEstado(texto, tipo) {
    const caja = $("estadoReporte");
    caja.textContent = texto;
    caja.className = `estado-envio ${tipo || ""}`;
}

function tarjeta(etiqueta, valor, detalle, clase) {
    return `<div class="metrica ${clase || ""}">
        <span class="etiqueta">${esc(etiqueta)}</span>
        <span class="valor">${esc(valor)}</span>
        ${detalle ? `<span class="detalle">${esc(detalle)}</span>` : ""}
    </div>`;
}

function renderizar(r) {
    $("periodoTexto").textContent =
        `Período: ${fechaTxt(r.desde)} al ${fechaTxt(r.hasta)}`;
    $("metricas").innerHTML =
        tarjeta("Cuotas cobradas", `${r.cuotasCantidad}`, `${dinero(r.cuotasMonto)} recaudados`, "") +
        tarjeta("Total ingresos", dinero(r.totalIngresos),
            `Cuotas ${dinero(r.cuotasMonto)} + otros ${dinero(r.totalIngresosMovimientos ?? r.totalIngresos)}`, "ingreso") +
        tarjeta("Total egresos", dinero(r.totalEgresos), "Gastos del período", "egreso") +
        tarjeta("Saldo neto", dinero(r.saldoNeto), r.saldoNeto >= 0 ? "Superávit del período" : "Déficit del período", "saldo") +
        tarjeta("Saldo inicial", dinero(r.saldoInicial), "Antes del período", "") +
        tarjeta("Saldo al cierre", dinero(r.saldoCierre), "Inicial + neto", "saldo");

    $("tablaMeses").innerHTML = (r.porMes || []).map((m) => `<tr>
        <td>${esc(m.etiqueta)}</td>
        <td class="num">${dinero(m.ingresos)}</td>
        <td class="num">${dinero(m.egresos)}</td>
        <td class="num">${dinero(m.saldo)}</td>
        <td class="num"><strong>${dinero(m.acumulado)}</strong></td></tr>`).join("")
        || `<tr><td colspan="5">Sin movimientos en el período</td></tr>`;

    const filasCat = (lista) => (lista || []).map((c) => `<tr>
        <td>${esc(c.categoria)}</td><td class="num">${esc(c.cantidad)}</td>
        <td class="num">${dinero(c.total)}</td></tr>`).join("")
        || `<tr><td colspan="3">Sin registros</td></tr>`;
    $("tablaIngresosCat").innerHTML = filasCat(r.ingresosPorCategoria);
    $("tablaEgresosCat").innerHTML = filasCat(r.egresosPorCategoria);

    // Libro diario: solo movimientos de ingreso/egreso (sin el detalle de cuotas
    // por socio, que se ve en la matriz). Primera linea: el total de cuotas del
    // periodo; despues los movimientos. El saldo recalculado parte del saldo
    // inicial, suma las cuotas de apertura y cierra en el saldo al cierre.
    const movimientos = (r.diario || []).filter((m) => m.categoria !== "Cuotas");
    let saldo = Number(r.saldoInicial || 0);
    let filaTotalCuotas = "";
    if (Number(r.cuotasCantidad) > 0) {
        saldo = Math.round((saldo + Number(r.cuotasMonto || 0)) * 100) / 100;
        filaTotalCuotas = `<tr class="fila-total-cuotas">
        <td>${esc(fechaTxt(r.desde))} al ${esc(fechaTxt(r.hasta))}</td>
        <td><span class="badge-tipo ingreso">Ingreso</span></td>
        <td><strong>TOTAL RECAUDADO EN CUOTAS (${esc(r.cuotasCantidad)} cuotas)</strong></td>
        <td>-</td>
        <td class="num"><strong>${dinero(r.cuotasMonto)}</strong></td>
        <td class="num">-</td>
        <td class="num"><strong>${dinero(saldo)}</strong></td></tr>`;
    }
    const filasDiario = movimientos.map((m) => {
        saldo = Math.round((saldo + (m.tipo === "Ingreso" ? Number(m.monto) : -Number(m.monto))) * 100) / 100;
        return `<tr>
        <td>${esc(m.fecha)}</td>
        <td><span class="badge-tipo ${m.tipo === "Ingreso" ? "ingreso" : "egreso"}">${esc(m.tipo)}</span></td>
        <td><strong>${esc(m.concepto)}</strong><br><small>${esc(m.categoria)}</small></td>
        <td>${esc(m.comprobante || "-")}</td>
        <td class="num">${m.ingreso ? dinero(m.ingreso) : "-"}</td>
        <td class="num">${m.egreso ? dinero(m.egreso) : "-"}</td>
        <td class="num"><strong>${dinero(saldo)}</strong></td></tr>`;
    }).join("");
    $("tablaDiario").innerHTML = (filaTotalCuotas + filasDiario)
        || `<tr><td colspan="7">No se registran movimientos en el período</td></tr>`;

    $("resultados").hidden = false;
    $("btnImprimir").hidden = false;
}

$("formReporte").addEventListener("submit", async (evento) => {
    evento.preventDefault();
    const cred = window.CentroAcceso.leerDeCampos(["usuario", "clave"]);
    if (!cred.usuario || !cred.clave) { mostrarEstado("Escribí usuario y contraseña (arriba, una sola vez).", "error"); return; }
    window.CentroAcceso.guardar(cred.usuario, cred.clave, cred.recordar);
    const clave = cred.clave;
    const usuario = cred.usuario;
    if (!evento.target.checkValidity()) { evento.target.reportValidity(); return; }
    const boton = $("btnVer");
    boton.disabled = true;
    mostrarEstado("Buscando movimientos…", "");
    $("resultados").hidden = true;
    try {
        const params = new URLSearchParams({
            reporte: "1", clave, usuario,
            desde: $("desde").value, hasta: $("hasta").value,
        });
        const resultado = await pedirJsonp(params);
        if (resultado && resultado.ok) {
            renderizar(resultado);
            mostrarEstado("", "");
        } else {
            mostrarEstado(`❌ No se pudo cargar el balance: ${(resultado && resultado.error) || "sin respuesta del conector"}.`, "error");
        }
    } catch (error) {
        mostrarEstado("No se pudo conectar (¿sin conexión?). Probá de nuevo.", "error");
    } finally { boton.disabled = false; }
});

$("btnImprimir").addEventListener("click", () => window.print());

(function iniciar() {
    const ahora = new Date();
    $("desde").value = `${ahora.getFullYear()}-01-01`;
    $("hasta").value = hoyISO();
    window.CentroAcceso.sincronizar(["usuario", "clave"]);
    if (window.CentroAcceso.estaLogueado()) {
        $("formReporte").requestSubmit();
    }
})();
