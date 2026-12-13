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

    def test_endpoint_configurable_en_admin_js(self):
        js = leer("docs/js/admin.js")
        self.assertIn("endpoint:", js)
        self.assertIn("no-cors", js)

    def test_portal_enlaza_a_la_administracion(self):
        self.assertIn('href="admin.html"', leer("docs/index.html"))


if __name__ == "__main__":
    unittest.main()
