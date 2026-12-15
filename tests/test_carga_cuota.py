import os
import unittest

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def leer(ruta):
    with open(os.path.join(RAIZ, ruta), encoding="utf-8") as f:
        return f.read()


class TestCargaCuotaPorMeses(unittest.TestCase):
    def test_formulario_pide_cantidad_primer_mes_y_total(self):
        html = leer("docs/admin.html")
        self.assertIn('id="cantidadMeses"', html)
        self.assertIn('id="mesInicio"', html)
        self.assertIn('id="vistaPreviaPeriodo"', html)
        self.assertIn("Total que paga el socio", html)
        self.assertNotIn('id="cuotaPeriodo"', html)  # chau, campo periodo confuso
        self.assertNotIn('id="cuotaMes"', html)

    def test_conector_reparte_y_controla_repetidos(self):
        gs = leer("apps_script/Codigo.gs")
        self.assertIn("cantidad_meses", gs)
        self.assertIn("mes_inicio", gs)
        self.assertIn("ya figura pagado", gs)
        self.assertIn("AUTO-", gs)
        self.assertIn("periodosDesde", leer("docs/js/admin.js"))


if __name__ == "__main__":
    unittest.main()
