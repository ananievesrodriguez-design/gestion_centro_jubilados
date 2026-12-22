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

    def test_matriz_lleva_al_formulario_precargado(self):
        js_matriz = leer("docs/js/matriz.js")
        self.assertIn("admin.html?socio=", js_matriz)
        self.assertIn("celda-cargar", js_matriz)
        js_admin = leer("docs/js/admin.js")
        self.assertIn("seleccionPendiente", js_admin)
        self.assertIn("aplicarSeleccionPendiente", js_admin)
        html_admin = leer("docs/admin.html")
        self.assertIn('id="volverMatriz"', html_admin)

    def test_comprobante_automatico(self):
        gs = leer("apps_script/Codigo.gs")
        self.assertIn("_comprobanteAuto", gs)
        self.assertIn('_comprobanteAuto("R"', gs)
        self.assertIn('_comprobanteAuto(tipo === "Egreso" ? "E" : "I"', gs)
        self.assertIn("_comprobanteUnico", gs)
        html = leer("docs/admin.html")
        self.assertIn('id="ayudaComprobanteCuota"', html)
        self.assertIn('id="ayudaComprobanteMov"', html)
        self.assertIn("actualizarAyudaComprobantes", leer("docs/js/admin.js"))

    def test_editar_cuota_existe_y_no_duplica_meses(self):
        html = leer("docs/admin.html")
        self.assertIn('id="formEditar"', html)
        self.assertIn('id="buscarCobro"', html)
        self.assertIn('id="btnAnular"', html)
        js = leer("docs/js/admin.js")
        self.assertIn("abrirEditor", js)
        self.assertIn("editar_buscar", js)
        gs = leer("apps_script/Codigo.gs")
        self.assertIn("_buscarCobrosSeguro", gs)
        self.assertIn("_editarCuota", gs)
        self.assertIn("ya figura pagado en otro cobro", gs)

    def test_conector_reparte_y_controla_repetidos(self):
        gs = leer("apps_script/Codigo.gs")
        self.assertIn("cantidad_meses", gs)
        self.assertIn("mes_inicio", gs)
        self.assertIn("ya figura pagado", gs)
        self.assertNotIn("AUTO-", gs)  # el recibo automatico ahora es R-APELLIDO-MM-AAAA
        self.assertIn("periodosDesde", leer("docs/js/admin.js"))


if __name__ == "__main__":
    unittest.main()
