/* Ingreso unico a la administracion (admin / matriz / reportes):
   usuario + contrasena recordados solo en este celular (localStorage).
   El servidor (Apps Script) valida USUARIO_ADMIN + CLAVE_ADMIN. */
"use strict";
window.CentroAcceso = (function () {
    const CLAVE_KEY = "centroAdminClave";
    const USUARIO_KEY = "centroAdminUsuario";

    function leerUsuario() {
        return (localStorage.getItem(USUARIO_KEY) || "").trim();
    }
    function leerClave() {
        return (localStorage.getItem(CLAVE_KEY) || "").trim();
    }
    function guardar(usuario, clave, recordar) {
        if (recordar && usuario && clave) {
            localStorage.setItem(USUARIO_KEY, usuario);
            localStorage.setItem(CLAVE_KEY, clave);
        } else {
            localStorage.removeItem(USUARIO_KEY);
            localStorage.removeItem(CLAVE_KEY);
        }
    }
    function credenciales() {
        return { usuario: leerUsuario(), clave: leerClave() };
    }
    function aplicarA(params) {
        const c = credenciales();
        if (c.usuario) params.set("usuario", c.usuario);
        if (c.clave) params.set("clave", c.clave);
        return params;
    }
    // Rellena #usuarioGlobal/#claveGlobal (o #usuario/#clave) desde lo recordado.
    function sincronizar(ids) {
        const usuario = leerUsuario();
        const clave = leerClave();
        ids.forEach((id) => {
            const campo = document.getElementById(id);
            if (!campo) return;
            if (/usuario/i.test(id) && usuario) campo.value = usuario;
            if (/clave/i.test(id) && clave) campo.value = clave;
        });
        const chk = document.getElementById("claveRecordarGlobal") ||
            document.getElementById("recordarGlobal");
        if (chk && (usuario || clave)) chk.checked = true;
    }
    function leerDeCampos(ids) {
        let usuario = "";
        let clave = "";
        ids.forEach((id) => {
            const campo = document.getElementById(id);
            if (!campo) return;
            if (/usuario/i.test(id)) usuario = campo.value.trim();
            if (/clave/i.test(id)) clave = campo.value.trim();
        });
        const chk = document.getElementById("claveRecordarGlobal") ||
            document.getElementById("recordarGlobal");
        return { usuario, clave, recordar: chk ? chk.checked : false };
    }
    function estaLogueado() {
        return !!(leerUsuario() && leerClave());
    }
    return { leerUsuario, leerClave, guardar, credenciales, aplicarA, sincronizar, leerDeCampos, estaLogueado };
})();
