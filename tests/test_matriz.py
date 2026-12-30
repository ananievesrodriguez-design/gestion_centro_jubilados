import os
import unittest

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def leer(ruta):
    with open(os.path.join(RAIZ, ruta), encoding="utf-8") as f:
        return f.read()


class TestMatriz(unittest.TestCase):
    def test_pagina_matriz_y_pdf(self):
        html = leer("docs/matriz.html")
        self.assertIn('id="formMatriz"', html)
        self.assertIn('id="btnPdf"', html)
        self.assertIn("js/matriz.js", html)

    def test_admin_enlaza_a_matriz(self):
        self.assertIn('href="matriz.html"', leer("docs/admin.html"))

    def test_conector_modo_matriz(self):
        gs = leer("apps_script/Codigo.gs")
        self.assertIn("p.matriz", gs)
        self.assertIn("_matriz(p)", gs)
        self.assertIn("_periodosCubiertos", gs)

    def test_matriz_pagado_lleva_a_editar_el_cobro(self):
        js = leer("docs/js/matriz.js")
        self.assertIn("celda-editar", js)
        self.assertIn("cuotasPorMes", js)
        self.assertIn("inscripcionCuotaId", js)
        admin = leer("docs/js/admin.js")
        self.assertIn("abrirCobroDesdeMatriz", admin)
        gs = leer("apps_script/Codigo.gs")
        self.assertIn("cuotasPorMes: cuotasPorMes", gs)
        self.assertIn("inscripcionCuotaId: inscripcionCuotaId", gs)

    def test_matriz_pagado_siempre_tocable(self):
        js = leer("docs/js/matriz.js")
        self.assertIn("editarMes=1", js)  # respaldo si el servidor aun no manda el ID
        admin = leer("docs/js/admin.js")
        self.assertIn("abrirCobroDeMatrizPorSocioMes", admin)

    def test_matriz_js_mismo_endpoint_y_genera_pdf(self):
        js_admin = leer("docs/js/admin.js")
        js_matriz = leer("docs/js/matriz.js")
        endpoint = [l for l in js_admin.splitlines() if "endpoint:" in l][0]
        self.assertIn(endpoint.split('"')[1], js_matriz)
        self.assertIn("generarPdfMatriz", js_matriz)
        self.assertIn("application/pdf", js_matriz)


if __name__ == "__main__":
    unittest.main()
