/* Matriz anual de cuotas: pide los datos al conector de Apps Script (modo matriz,
   JSONP con clave) y puede descargar el PDF horizontal estilo Render. */
"use strict";
const CONFIG = {
    endpoint: "https://script.google.com/macros/s/AKfycbzfU_BxUU7tgeovBkrq23Iy5Ue4DlDUQv9TfSUrFQaTbNr08X5S_AGiQc-9ZLdRgJcx/exec",
    // credenciales en window.CentroAcceso (js/acceso.js)
};
const MESES_CORTOS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const $ = (id) => document.getElementById(id);
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => (
    {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const dinero = (n) => "$" + Number(n || 0).toLocaleString("en-US", {minimumFractionDigits: 2});

let datosMatriz = null;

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
    const caja = $("estadoMatriz");
    caja.textContent = texto;
    caja.className = `estado-envio ${tipo || ""}`;
}

function renderizarMatriz(resultado) {
    datosMatriz = resultado;
    const socios = resultado.socios || [];
    $("resumenTexto").textContent =
        `Matriz ${resultado.anio} — ${socios.length} socios (activos: ${resultado.totalActivos ?? "-"})`;
    $("tablaMatriz").innerHTML = socios.map((s) => {
        const cobradores = (s.cobradores || []).join(", ") || "Sin cobrador";
        const meses = (s.meses || []).map((pagado, i) => {
            const monto = (s.montosPorMes || [])[i] || 0;
            if (pagado) {
                const cuotaId = (s.cuotasPorMes || [])[i];
                const check = `<span class="check-pagado">✓${monto ? `<small class="mes-monto">$${Number(monto).toLocaleString("es-AR")}</small>` : ""}</span>`;
                if (cuotaId) {
                    const hrefEditar = `admin.html?editar=${encodeURIComponent(cuotaId)}&origen=matriz&anio=${resultado.anio}`;
                    return `<td class="num"><a class="celda-editar" href="${hrefEditar}" title="Modificar o anular este cobro (${esc(s.nombre)})" aria-label="Modificar o anular el pago de ${esc(s.nombre)}">${check}</a></td>`;
                }
                // Respaldo si el servidor todavia no devuelve el ID:
                // enlaza al editor buscando por socio y mes.
                const mesParamFb = `${resultado.anio}-${String(i + 1).padStart(2, "0")}`;
                const hrefFb = `admin.html?socio=${encodeURIComponent(s.nro_socio)}&mes=${mesParamFb}&editarMes=1&origen=matriz&anio=${resultado.anio}`;
                return `<td class="num"><a class="celda-editar" href="${hrefFb}" title="Modificar o anular este cobro (${esc(s.nombre)})" aria-label="Modificar o anular el pago de ${esc(s.nombre)}">${check}</a></td>`;
            }
            const mesParam = `${resultado.anio}-${String(i + 1).padStart(2, "0")}`;
            const hrefCargar = `admin.html?socio=${encodeURIComponent(s.nro_socio)}&mes=${mesParam}&cantidad=1&concepto=cuota_mensual&origen=matriz`;
            return `<td class="num"><a class="guion-pendiente celda-cargar" href="${hrefCargar}" title="Cargar cuota de ${esc(s.nombre)} — ${esc(mesParam)}" aria-label="Cargar cuota pendiente de ${esc(s.nombre)}">–</a></td>`;
        }).join("");
        const hrefSocio = `admin.html?socio=${encodeURIComponent(s.nro_socio)}&origen=matriz`;
        return `<tr>
            <td><strong>#${esc(s.nro_socio)}</strong></td>
            <td><strong><a class="nombre-link" href="${hrefSocio}" title="Cargar cuota para este socio">${esc(s.nombre)}</a></strong></td>
            <td>${esc(cobradores)}</td>
            <td class="num">${s.inscripcion
                ? (s.inscripcionCuotaId
                    ? `<a class="celda-editar" href="admin.html?editar=${encodeURIComponent(s.inscripcionCuotaId)}&origen=matriz&anio=${resultado.anio}" title="Modificar o anular la inscripción" aria-label="Modificar o anular la inscripción de ${esc(s.nombre)}"><span class="check-inscripcion">★</span></a>`
                    : '<span class="check-inscripcion">★</span>')
                : '<span class="guion-pendiente">–</span>'}</td>
            ${meses}
            <td class="num"><strong>${dinero(s.total)}</strong></td></tr>`;
    }).join("") || `<tr><td colspan="17">No se encontraron socios para mostrar.</td></tr>`;
    $("resultados").hidden = false;
    $("btnPdf").hidden = false;
}

/* ---------- PDF horizontal A4 (misma maqueta que routes/socios.py) ---------- */
function _textoPdf(s) {
    const limpio = String(s ?? "").replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
    return `(${limpio})`;
}

function generarPdfMatriz(socios, anio) {
    const anchoPagina = 842, altoPagina = 595, altoFila = 18;
    const anchos = [42, 120, 72, 42, ...Array(12).fill(34), 58];
    const anchoTabla = anchos.reduce((a, b) => a + b, 0);
    const inicioX = (anchoPagina - anchoTabla) / 2;
    const encabezado = ["Socio", "Apellido y Nombre", "Cobrador", "Inscrip.", ...MESES_CORTOS, "Total"];
    const filasPorPagina = 27;
    const grupos = [];
    for (let i = 0; i < socios.length; i += filasPorPagina) grupos.push(socios.slice(i, i + filasPorPagina));
    if (!grupos.length) grupos.push([]);

    const contenidos = grupos.map((filas, numeroPagina) => {
        const comandos = [];
        let y = altoPagina - 54;
        comandos.push("0 0 0 rg");
        comandos.push(`BT /F1 14 Tf ${inicioX.toFixed(2)} ${altoPagina - 30} Td ${_textoPdf(`Matriz anual de cuotas - ${anio}`)} Tj ET`);
        comandos.push(`BT /F1 8 Tf ${inicioX.toFixed(2)} ${altoPagina - 43} Td ${_textoPdf(`Socios incluidos: ${socios.length}`)} Tj ET`);
        let x = inicioX;
        encabezado.forEach((texto, colIdx) => {
            comandos.push("0.12 0.25 0.42 rg");
            comandos.push(`${x.toFixed(2)} ${(y - altoFila + 3).toFixed(2)} ${anchos[colIdx]} ${altoFila} re f`);
            comandos.push(`BT /F1 7 Tf 1 1 1 rg ${(x + 3).toFixed(2)} ${(y - 11).toFixed(2)} Td ${_textoPdf(texto)} Tj ET`);
            x += anchos[colIdx];
        });
        y -= altoFila;
        filas.forEach((s, idxFila) => {
            x = inicioX;
            if (idxFila % 2) {
                comandos.push("0.94 0.96 0.98 rg");
                comandos.push(`${inicioX.toFixed(2)} ${(y - altoFila + 3).toFixed(2)} ${anchoTabla} ${altoFila} re f`);
            }
            const valores = [
                `#${s.nro_socio ?? ""}`,
                String(s.nombre || "").slice(0, 24),
                ((s.cobradores || []).join(", ") || "Sin cobrador").slice(0, 13),
                s.inscripcion ? "Si" : "-",
                ...(s.meses || []).map((pagado) => (pagado ? "X" : "-")),
                dinero(s.total),
            ];
            comandos.push("0 0 0 rg");
            valores.forEach((valor, colIdx) => {
                comandos.push(`BT /F1 7 Tf ${(x + 3).toFixed(2)} ${(y - 11).toFixed(2)} Td ${_textoPdf(valor)} Tj ET`);
                x += anchos[colIdx];
            });
            y -= altoFila;
        });
        comandos.push(`BT /F1 7 Tf ${inicioX.toFixed(2)} 22 Td ${_textoPdf(`Página ${numeroPagina + 1} de ${grupos.length}`)} Tj ET`);
        return comandos.join("\n");
    });

    const objetos = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        `<< /Type /Pages /Kids [${grupos.map((_, i) => `${4 + i * 2} 0 R`).join(" ")}] /Count ${grupos.length} >>`,
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    ];
    contenidos.forEach((contenido, indice) => {
        const idPagina = 4 + indice * 2;
        objetos.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${anchoPagina} ${altoPagina}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${idPagina + 1} 0 R >>`);
        objetos.push(`<< /Length ${contenido.length} >>\nstream\n${contenido}\nendstream`);
    });

    let pdf = "%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n";
    const offsets = [0];
    objetos.forEach((objeto, i) => {
        offsets.push(pdf.length);
        pdf += `${i + 1} 0 obj\n${objeto}\nendobj\n`;
    });
    const posicionXref = pdf.length;
    pdf += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objetos.length; i++) {
        pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
    }
    pdf += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${posicionXref}\n%%EOF\n`;
    const bytes = Uint8Array.from(pdf, (ch) => ch.charCodeAt(0) & 0xff);
    return new Blob([bytes], {type: "application/pdf"});
}

function descargarPdf() {
    if (!datosMatriz) return;
    const blob = generarPdfMatriz(datosMatriz.socios || [], datosMatriz.anio);
    const url = URL.createObjectURL(blob);
    const enlace = document.createElement("a");
    enlace.href = url;
    enlace.download = `matriz_cuotas_${datosMatriz.anio}.pdf`;
    document.body.appendChild(enlace);
    enlace.click();
    enlace.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ---------- Inicio y eventos ---------- */
$("formMatriz").addEventListener("submit", async (evento) => {
    evento.preventDefault();
    const cred = window.CentroAcceso.leerDeCampos(["usuario", "clave"]);
    if (!cred.usuario || !cred.clave) { mostrarEstado("Escribí usuario y contraseña (arriba, una sola vez).", "error"); return; }
    window.CentroAcceso.guardar(cred.usuario, cred.clave, cred.recordar);
    const clave = cred.clave;
    const usuario = cred.usuario;
    if (!evento.target.checkValidity()) { evento.target.reportValidity(); return; }
    const boton = $("btnVer");
    boton.disabled = true;
    mostrarEstado("Buscando cuotas…", "");
    try {
        const params = new URLSearchParams({
            matriz: "1", clave, usuario, anio: $("anio").value,
        });
        const resultado = await pedirJsonp(params);
        if (resultado && resultado.ok) {
            renderizarMatriz(resultado);
            mostrarEstado("", "");
        } else {
            mostrarEstado(`❌ No se pudo cargar la matriz: ${(resultado && resultado.error) || "sin respuesta del conector"}.`, "error");
        }
    } catch (error) {
        mostrarEstado("No se pudo conectar (¿sin conexión?). Probá de nuevo.", "error");
    } finally { boton.disabled = false; }
});
$("btnPdf").addEventListener("click", descargarPdf);
$("anioAnterior").addEventListener("click", () => {
    $("anio").value = String(Number($("anio").value || new Date().getFullYear()) - 1);
    if (datosMatriz) $("formMatriz").requestSubmit();
});
$("anioSiguiente").addEventListener("click", () => {
    $("anio").value = String(Number($("anio").value || new Date().getFullYear()) + 1);
    if (datosMatriz) $("formMatriz").requestSubmit();
});

(function iniciar() {
    const anioParam = new URLSearchParams(location.search).get("anio");
    $("anio").value = anioParam && /^\d{4}$/.test(anioParam)
        ? anioParam : String(new Date().getFullYear());
    window.CentroAcceso.sincronizar(["usuario", "clave"]);
    if (window.CentroAcceso.estaLogueado()) {
        $("formMatriz").requestSubmit();
    }
})();
