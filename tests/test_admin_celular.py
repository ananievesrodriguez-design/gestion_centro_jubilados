import os
import unittest

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def leer(ruta):
    with open(os.path.join(RAIZ, ruta), encoding="utf-8") as f:
        return f.read()


class TestAdminCelular(unittest.TestCase):
    def test_pagina_admin_existe_y_es_privada_para_buscadores(self):
        html = leer("docs/admin.html")
        self.assertIn('name="robots" content="noindex', html)
        self.assertIn('id="formCuota"', html)
        self.assertIn('id="formMovimiento"', html)
        self.assertIn("js/admin.js", html)

    def test_conector_apps_script_usa_las_pestanas_reales(self):
        gs = leer("apps_script/Codigo.gs")
        for pestana in ('"cobro_cuotas"', '"movimientos_caja"', '"socios"'):
            self.assertIn(pestana, gs)
        self.assertIn("CLAVE_ADMIN", gs)
        self.assertIn("doPost", gs)
        # v2: planilla por ID explicito + diagnostico (evita escribir en una hoja vacia)
        self.assertIn("ID_PLANILLA", gs)
        self.assertIn("openById", gs)
        self.assertIn("diag", gs)
        self.assertIn("_jsonp", gs)

    def test_endpoint_configurable_en_admin_js(self):
        js = leer("docs/js/admin.js")
        self.assertIn("endpoint:", js)
        self.assertIn("enviarPorJsonp", js)  # lee la respuesta real de Apps Script

    def test_buscador_de_socios_visible_y_tactil(self):
        html = leer("docs/admin.html")
        self.assertIn('id="socioSugerencias"', html)
        self.assertNotIn('id="sociosLista"', html)  # sin datalist nativo (no anda en el celular)
        js = leer("docs/js/admin.js")
        self.assertIn("candidatosSocios", js)
        self.assertIn("cargarSociosProtegidos", js)
        gs = leer("apps_script/Codigo.gs")
        self.assertIn("p.socios", gs)
        self.assertIn("_sociosListaSeguro", gs)

    def test_editar_ingreso_egreso_y_anular(self):
        html = leer("docs/admin.html")
        self.assertIn('id="formEditarMovimiento"', html)
        self.assertIn('id="buscarMovimiento"', html)
        self.assertIn('id="btnAnularMov"', html)
        js = leer("docs/js/admin.js")
        self.assertIn("abrirEditorMovimiento", js)
        self.assertIn("editar_buscar_mov", js)
        gs = leer("apps_script/Codigo.gs")
        self.assertIn("_buscarMovimientosSeguro", gs)
        self.assertIn("_editarMovimiento", gs)
        self.assertIn('"Anulado"', gs)

    def test_panel_menu_y_clave_unica(self):
        html = leer("docs/admin.html")
        for solapa in ("tabCuota", "tabMovimiento", "tabEditar", "tabSocios", "tabNovedades", "tabConfig"):
            self.assertIn(f'id="{solapa}"', html)
        self.assertIn('id="claveGlobal"', html)
        self.assertNotIn("clave-campo", html)
        js = leer("docs/js/admin.js")
        self.assertIn("function claveGlobal(", js)
        self.assertIn("mostrarSeccion", js)
        gs = leer("apps_script/Codigo.gs")
        self.assertIn("_guardarSocio", gs)
        self.assertIn("_guardarNovedad", gs)
        self.assertIn("_guardarConfig", gs)

    def test_ingreso_unico_usuario_y_clave(self):
        self.assertTrue(os.path.isfile(os.path.join(RAIZ, "docs/js/acceso.js")))
        for pagina in ("docs/admin.html", "docs/matriz.html", "docs/reportes.html"):
            html = leer(pagina)
            self.assertIn("usuario", html)
            self.assertIn("acceso.js", html)
        self.assertIn("CentroAcceso", leer("docs/js/acceso.js"))
        gs = leer("apps_script/Codigo.gs")
        self.assertIn("USUARIO_ADMIN", gs)
        self.assertIn("_accesoValido", gs)

    def test_listado_caja_con_botones(self):
        html = leer("docs/admin.html")
        self.assertIn('id="tablaCajaMovimientos"', html)
        self.assertIn("btnAgregarMov", html)
        js = leer("docs/js/admin.js")
        self.assertIn("cargarListadoCaja", js)
        self.assertIn("movimientos_listar", js)
        self.assertIn("_listarMovimientosSeguro", leer("apps_script/Codigo.gs"))

    def test_inicio_simple_y_clave_solo_si_hace_falta(self):
        html = leer("docs/admin.html")
        self.assertIn('id="seccionInicio"', html)
        self.assertIn('id="tabInicio"', html)
        self.assertIn("¿Qué querés hacer?", html)
        self.assertRegex(html, r'id="tarjetaIngreso"[^>]*\bhidden\b')
        js = leer("docs/js/admin.js")
        self.assertIn("estaLogueado", leer("docs/js/acceso.js"))
        # el formulario de cuota va numerado paso a paso
        self.assertIn("1) ¿A quién le cobramos?", html)
        self.assertIn("5) ¿Cuánto pagó en total?", html)

    def test_interviene_es_desplegable_de_cobradores(self):
        html = leer("docs/admin.html")
        self.assertIn('<select id="movInterviene" name="interviene">', html)
        js = leer("docs/js/admin.js")
        self.assertIn("poblarDesplegableCobradores", js)
        self.assertIn("cargarCobradoresProtegidos", js)
        gs = leer("apps_script/Codigo.gs")
        self.assertIn("p.cobradores", gs)
        self.assertIn("_cobradoresSeguro", gs)

    def test_portal_enlaza_a_la_administracion(self):
        self.assertIn('href="admin.html"', leer("docs/index.html"))


if __name__ == "__main__":
    unittest.main()
