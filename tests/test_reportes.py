import os
import unittest

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def leer(ruta):
    with open(os.path.join(RAIZ, ruta), encoding="utf-8") as f:
        return f.read()


class TestReportes(unittest.TestCase):
    def test_pagina_reportes_existe(self):
        html = leer("docs/reportes.html")
        self.assertIn('id="formReporte"', html)
        self.assertIn('id="desde"', html)
        self.assertIn('id="hasta"', html)
        self.assertIn("js/reportes.js", html)
        self.assertIn('href="admin.html"', html)
        # Sin tabla de cuotas por socio: ese detalle vive en la matriz anual
        self.assertNotIn("tablaCuotasSocio", html)
        self.assertNotIn("Cuotas cobradas por socio", html)

    def test_diario_solo_movimientos_y_cierre_en_cuotas(self):
        js = leer("docs/js/reportes.js")
        self.assertIn('m.categoria !== "Cuotas"', js)
        self.assertIn("TOTAL RECAUDADO EN CUOTAS", js)
        # El total de cuotas va primero en el diario (antes de los movimientos)
        self.assertIn("filaTotalCuotas + filasDiario", js)

    def test_diario_imprime_en_pagina_nueva_con_encabezado(self):
        html = leer("docs/reportes.html")
        self.assertIn('id="seccionDiario"', html)
        css = leer("docs/css/reportes.css")
        self.assertIn("#seccionDiario { break-before: page; }", css)
        self.assertIn("table-header-group", css)

    def test_admin_enlaza_a_reportes(self):
        self.assertIn('href="reportes.html"', leer("docs/admin.html"))

    def test_conector_tiene_modo_reporte(self):
        gs = leer("apps_script/Codigo.gs")
        self.assertIn("p.reporte", gs)
        self.assertIn("_reporte(p)", gs)
        self.assertIn("saldoCierre", gs)
        self.assertIn("cuotasPorSocio", gs)

    def test_reportes_js_usa_el_mismo_conector(self):
        js_admin = leer("docs/js/admin.js")
        js_reportes = leer("docs/js/reportes.js")
        endpoint_admin = [l for l in js_admin.splitlines() if "endpoint:" in l][0]
        self.assertIn(endpoint_admin.split('"')[1], js_reportes)
        self.assertIn("reporte: \"1\"", js_reportes)


if __name__ == "__main__":
    unittest.main()
