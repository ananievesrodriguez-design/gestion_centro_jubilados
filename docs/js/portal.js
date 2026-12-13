/* Portal estatico del Centro (GitHub Pages).
   Lee datos.json (generado por generar_datos_publicos.py desde la base/Sheet).
   Privacidad: datos.json NO contiene DNI en claro, telefonos, emails ni montos.
   La consulta compara sha256(dni) en el navegador o el nro de socio exacto. */
(function () {
    "use strict";
    const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
                   "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
    const $ = (id) => document.getElementById(id);
    const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => (
        {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
    let datos = null;

    const hoy = new Date();
    const diaHoy = hoy.getDate(), mesHoy = hoy.getMonth() + 1, anioHoy = hoy.getFullYear();
    $("hoyFecha").textContent = `(${String(diaHoy).padStart(2, "0")}/${String(mesHoy).padStart(2, "0")})`;
    $("mesNombre").textContent = `(${MESES[mesHoy - 1]})`;

    function edadQueCumple(c) { return anioHoy - c.anio_nacimiento; }

    function renderCumpleHoy() {
        const lista = (datos.cumpleanos || []).filter(c => c.dia === diaHoy && c.mes === mesHoy);
        $("cumpleHoyCount").textContent = `${lista.length} socio${lista.length === 1 ? "" : "s"}`;
        $("cumpleHoy").innerHTML = lista.length ? `<div class="row g-3 mb-4">${lista.map(c => `
            <div class="col-md-6 col-lg-4"><div class="card card-amigable cumple-card p-3">
                <div class="mb-2"><span class="edad-badge">${edadQueCumple(c)} años</span></div>
                <strong class="fs-5 d-block text-dark">${esc(c.nombre)}</strong>
            </div></div>`).join("")}</div>`
        : `<div class="card card-amigable bg-white text-center p-4">
               <i class="fas fa-cake-candles icono-grande text-muted"></i>
               <h5 class="fw-bold text-dark mt-3 mb-2">Hoy no hay cumpleaños</h5>
               <p class="text-muted">Ningún socio cumple años hoy. ¡Volvé mañana para ver quiénes celebran!</p>
           </div>`;
    }

    function renderCumpleMes() {
        const lista = (datos.cumpleanos || []).filter(c => c.mes === mesHoy)
            .sort((a, b) => a.dia - b.dia || a.nombre.localeCompare(b.nombre));
        $("cumpleMes").innerHTML = lista.length ? `
            <div class="table-responsive"><table class="table table-hover align-middle">
              <thead class="table-light"><tr class="small text-secondary">
                <th class="text-center" style="width:80px;">Día</th><th>Socio</th><th class="text-center" style="width:100px;">Edad</th></tr></thead>
              <tbody>${lista.map(c => `<tr>
                <td data-label="Día" class="text-center fw-bold text-primary fs-6">${String(c.dia).padStart(2, "0")}</td>
                <td data-label="Socio"><strong>${esc(c.nombre)}</strong></td>
                <td data-label="Edad" class="text-center"><span class="edad-badge">${edadQueCumple(c)} años</span></td>
              </tr>`).join("")}</tbody></table></div>`
        : `<div class="card card-amigable bg-white text-center p-4">
               <i class="fas fa-calendar icono-grande text-muted"></i>
               <h5 class="fw-bold text-dark mt-3 mb-2">No hay cumpleaños este mes</h5>
               <p class="text-muted">No se registran socios con cumpleaños en este mes.</p>
           </div>`;
    }

    function renderNovedades() {
        const novedades = datos.novedades || [];
        $("novedadesCount").textContent = novedades.length
            ? `${novedades.length} novedad${novedades.length === 1 ? "" : "es"}` : "";
        $("novedades").innerHTML = novedades.length ? `<div class="row g-3 mb-4">${novedades.map(n => `
            <div class="col-md-6 col-lg-4"><div class="card novedad-card h-100 p-3">
                ${n.imagen_url
                    ? `<img src="${esc(n.imagen_url)}" class="img-fluid-novedad mb-3" alt="${esc(n.titulo)}">`
                    : `<div class="bg-light d-flex align-items-center justify-content-center rounded-3 mb-3" style="height:160px;border:1px dashed #ddd;"><span class="text-muted small">Sin imagen</span></div>`}
                <div class="mb-2"><span class="badge bg-primary fs-6">${esc(n.fecha)}</span></div>
                <h5 class="fw-bold text-dark mb-2">${esc(n.titulo)}</h5>
                <p class="text-muted small mb-3">${esc(n.contenido || "Sin descripción.")}</p>
            </div></div>`).join("")}</div>`
        : `<div class="card card-amigable bg-white text-center p-4">
               <i class="fas fa-bullhorn icono-grande text-muted"></i>
               <h5 class="fw-bold text-dark mt-3 mb-2">No hay novedades registradas</h5>
               <p class="text-muted">Pronto publicaremos avisos y comunicados del centro.</p>
           </div>`;
    }

    function renderDocumentosYGaleria() {
        const arch = datos.archivos || {estatuto: [], memoria_balance: [], fotos: []};
        const tarjeta = (icono, titulo, texto, items, claseBtn, etiqueta) => {
            const primero = items[0];
            return `<div class="col-md-6 col-lg-4"><div class="card card-amigable h-100"><div class="card-body text-center p-4">
                <div class="icono-grande text-primary">${icono}</div>
                <h5 class="fw-bold text-dark mb-2">${titulo}</h5><p class="text-muted small mb-3">${texto}</p>
                ${primero && primero.url
                    ? `<a href="${esc(primero.url)}" class="btn ${claseBtn} btn-grande w-100" target="_blank" rel="noopener">${etiqueta}</a>`
                    : `<button class="btn btn-outline-secondary btn-grande w-100" disabled>${etiqueta.includes("Descargar") ? "📄 Próximamente" : "🖼️ Sin fotos"}</button>`}
            </div></div></div>`;
        };
        $("documentos").innerHTML =
            tarjeta("📜", "Estatuto del Centro", "Descargá el estatuto institucional vigente.", arch.estatuto, "btn-primary", "📄 Descargar PDF") +
            tarjeta("📊", "Memoria y Balance", "Memoria anual y balance del ejercicio cerrado.", arch.memoria_balance, "btn-success", "📄 Descargar PDF") +
            tarjeta("🖼️", "Galería de Fotos", "Fotos de eventos y actividades del centro.", arch.fotos.length ? [{url: "#seccionFotos"}] : [], "btn-info", "Ver Galería");

        const fotos = arch.fotos || [];
        $("fotosCount").textContent = fotos.length ? `${fotos.length} foto${fotos.length === 1 ? "" : "s"}` : "";
        $("galeria").innerHTML = fotos.length ? `<div class="row g-3">${fotos.map(f => `
            <div class="col-md-6 col-lg-4 col-xl-3"><div class="card card-amigable h-100 p-2">
                <a href="${esc(f.url)}" target="_blank" rel="noopener" class="d-block">
                  <img src="${esc(f.url)}" class="img-fluid rounded-3" alt="${esc(f.titulo)}" style="width:100%;height:200px;object-fit:cover;">
                </a>
                <div class="p-3"><h6 class="fw-bold text-dark mb-1">${esc(f.titulo)}</h6>
                <p class="text-muted small mb-2">${esc(f.descripcion || "")}</p>
                <a href="${esc(f.url)}" target="_blank" rel="noopener" class="btn btn-outline-primary btn-sm w-100">📥 Ver / Descargar</a></div>
            </div></div>`).join("")}</div>`
        : `<div class="card card-amigable bg-white text-center p-4">
               <i class="fas fa-image icono-grande text-muted"></i>
               <h5 class="fw-bold text-dark mt-3 mb-2">No hay fotos registradas</h5>
               <p class="text-muted">Pronto publicaremos imágenes de las actividades del centro.</p>
           </div>`;
    }

    function renderComision() {
        const lista = datos.comision || [];
        $("comision").innerHTML = lista.length ? lista.map(c => `
            <div class="col-md-6 col-xl-4"><article class="card card-amigable portal-authority-card h-100">
              <div class="card-body"><p class="portal-authority-role mb-2">${esc(c.cargo)}</p>
              <h4 class="h5 fw-bold mb-0">${esc(c.nombre)}</h4></div>
            </article></div>`).join("")
        : `<div class="col-12"><div class="alert alert-light border mb-0" role="status">No hay datos registrados de la Comisión Directiva.</div></div>`;
    }

    async function sha256Hex(texto) {
        const buffer = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
        return Array.from(new Uint8Array(buffer)).map(b => b.toString(16).padStart(2, "0")).join("");
    }

    const ETIQUETAS_ESTADO = {
        al_dia: ["🟢 Al día", "estado-al_dia text-white"],
        debe: ["🟡 Debe cuotas", "estado-debe text-white"],
        sin_pagos: ["⚪ Sin pagos registrados", "estado-sin_pagos text-white"],
        vitalicio: ["⭐ Socio Vitalicio", "estado-vitalicio text-white"],
    };

    function renderResultado(socio) {
        const box = $("resultadoConsulta");
        if (!socio) {
            box.innerHTML = `<div class="alert alert-warning text-center rounded-4 p-4 shadow-sm">
                <h5 class="fw-bold">No encontramos ese socio</h5>
                <p class="mb-0">Revisá que el DNI o número de socio esté bien escrito y probá nuevamente.</p></div>`;
            return;
        }
        const esHoy = socio.cumple_dia === diaHoy && socio.cumple_mes === mesHoy;
        const esMes = !esHoy && socio.cumple_mes === mesHoy;
        const [textoEstado, claseEstado] = ETIQUETAS_ESTADO[socio.estado_cuota] || ETIQUETAS_ESTADO.sin_pagos;
        const pagos = (socio.ultimos_pagos || []).map(p => `<tr>
            <td data-label="Fecha">${esc(p.fecha)}</td>
            <td data-label="Período"><span class="badge bg-light text-dark border">${esc(p.periodo)}</span></td></tr>`).join("");
        box.innerHTML = `
          ${esHoy ? `<div class="cumple-card p-4 mb-4 text-center shadow-sm">
              <i class="fas fa-birthday-cake icono-grande text-warning"></i>
              <h4 class="fw-bold text-dark mb-1">🎂 ¡Muy Feliz Cumpleaños, ${esc(socio.primer_nombre)}! 🎉</h4>
              <p class="mb-0 text-dark">Toda la Comisión Directiva y la comunidad del Centro le deseamos que pase un día maravilloso rodeado/a de mucho cariño.</p></div>` : ""}
          ${esMes ? `<div class="alert alert-info border-0 rounded-3 shadow-sm d-flex align-items-center gap-3 mb-4">
              <i class="fas fa-gift icono-grande text-info"></i>
              <div><strong class="d-block">¡Mes de su Cumpleaños!</strong>
              <span>Le enviamos un cordial saludo en este mes especial de parte de toda la institución.</span></div></div>` : ""}
          <div class="card card-amigable shadow-sm rounded-4 mb-4"><div class="card-body p-4">
              <div class="d-flex justify-content-between align-items-start flex-wrap gap-2 border-bottom pb-3 mb-3">
                  <div><span class="badge bg-primary fs-6 px-3 py-1">Socio N° ${esc(socio.nro_socio)}</span>
                      <h3 class="fw-bold text-dark mt-2 mb-0">Hola, ${esc(socio.primer_nombre)}</h3></div>
                  <div class="text-end"><span class="text-muted small d-block">Cuotas:</span>
                      <span class="badge fs-6 px-3 py-2 ${claseEstado}">${textoEstado}</span></div>
              </div>
              <p class="text-dark mb-3">${esc(socio.detalle_cuota || "")}</p>
              ${pagos ? `<h4 class="fw-bold text-dark mb-3">Tus últimos pagos registrados</h4>
                <div class="table-responsive"><table class="table table-hover align-middle mb-0">
                  <thead class="table-light"><tr class="small text-secondary"><th>Fecha</th><th>Período</th></tr></thead>
                  <tbody>${pagos}</tbody></table></div>`
              : `<p class="alert alert-info mb-0" role="status">No hay pagos registrados para mostrar. Si tenés dudas, consultá en secretaría.</p>`}
          </div></div>`;
    }

    $("formConsulta").addEventListener("submit", async (evento) => {
        evento.preventDefault();
        if (!datos) return;
        const criterioRaw = $("criterioSocio").value.trim();
        const digitos = criterioRaw.replace(/\D/g, "");
        let socio = (datos.consulta || []).find(c => String(c.nro_socio) === digitos || String(c.nro_socio) === criterioRaw) || null;
        if (!socio && digitos) {
            try {
                const hash = await sha256Hex(digitos);
                socio = (datos.consulta || []).find(c => c.dni_hash === hash) || null;
            } catch (e) { /* crypto.subtle requiere contexto seguro (https/localhost) */ }
        }
        renderResultado(socio);
        $("resultadoConsulta").scrollIntoView({behavior: "smooth", block: "nearest"});
    });

    async function cargar() {
        try {
            const respuesta = await fetch("datos.json", {cache: "no-cache"});
            if (!respuesta.ok) throw new Error(`HTTP ${respuesta.status}`);
            datos = await respuesta.json();
            const inst = datos.institucion || {};
            if (inst.nombre) { $("brandNombre").textContent = inst.nombre; $("footerNombre").textContent = inst.nombre; }
            if (inst.logo_url) { const logo = $("logoBrand"); logo.src = inst.logo_url; logo.hidden = false;
                                 logo.alt = `Logo de ${inst.nombre || "Centro de Jubilados"}`; }
            const direccion = [inst.direccion, inst.ciudad_provincia].filter(Boolean).join(" — ");
            $("sedeTexto").textContent = direccion || "Consultá en secretaría";
            renderCumpleHoy(); renderCumpleMes(); renderNovedades();
            renderDocumentosYGaleria(); renderComision();
        } catch (error) {
            $("resultadoConsulta").innerHTML = `<div class="alert alert-warning text-center rounded-4 p-4 shadow-sm">
                <h5 class="fw-bold">No se pudieron cargar los datos</h5>
                <p class="mb-0">Intentá recargar la página en unos minutos.</p></div>`;
            console.error(error);
        }
    }
    cargar();
})();
