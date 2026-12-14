import unittest
from datetime import date
from unittest.mock import patch

import generar_datos_publicos as g


class TestResumenCuota(unittest.TestCase):
    def test_al_dia_con_mes_actual(self):
        hoy = date(2026, 12, 13)
        cobros = [{"mes": 12, "anio": 2026, "periodo": "Diciembre 2026", "fecha_cobro": "2026-11-02"}]
        estado, detalle = g.resumen_cuota(cobros, "Activo", hoy)
        self.assertEqual(estado, "al_dia")
        self.assertIn("Diciembre 2026", detalle)

    def test_debe_desde_primer_mes_sin_cubrir(self):
        hoy = date(2026, 12, 13)
        cobros = [{"mes": 1, "anio": 2026, "periodo": "Enero 2026", "fecha_cobro": "2026-01-05"}]
        estado, detalle = g.resumen_cuota(cobros, "Activo", hoy)
        self.assertEqual(estado, "debe")
        self.assertIn("Febrero 2026", detalle)

    def test_anual_cubre_todo_el_ano(self):
        hoy = date(2026, 12, 13)
        cobros = [{"mes": None, "anio": 2026, "periodo": "Pago anual 2026", "fecha_cobro": "2026-01-05"}]
        estado, _ = g.resumen_cuota(cobros, "Activo", hoy)
        self.assertEqual(estado, "al_dia")

    def test_sin_pagos_y_vitalicio(self):
        hoy = date(2026, 12, 13)
        self.assertEqual(g.resumen_cuota([], "Activo", hoy)[0], "sin_pagos")
        self.assertEqual(g.resumen_cuota([], "Vitalicio", hoy)[0], "vitalicio")


class TestSanitizado(unittest.TestCase):
    def test_datos_publicos_sin_datos_sensibles(self):
        datos = {
            "socios": [{
                "id": 7, "nro_socio": 7, "dni": "12345678", "nombre": "Maria",
                "apellido": "Perez", "estado": "Activo", "telefono": "3834000000",
                "email": "maria@example.com", "direccion": "Calle 1",
                "fecha_nacimiento": "1950-12-13",
            }],
            "cobro_cuotas": [{
                "id": 1, "socio_id": 7, "mes": 12, "anio": 2026,
                "periodo": "Diciembre 2026", "fecha_cobro": "2026-12-01",
                "monto": 2000, "nro_recibo": "REC-001",
            }],
            "novedades": [], "archivos_portal": [], "comision_directiva": [],
            "logo_storage": None,
        }
        with patch.object(g, "resolver_archivo", return_value=None), \
             patch.object(g, "institucion_desde_json", return_value={
                 "nombre": "Centro", "subtitulo": "", "direccion": "",
                 "ciudad_provincia": "", "telefono": "", "email": ""}):
            salida = g.construir(datos)
        texto = str(salida["consulta"])
        self.assertNotIn("12345678", texto)          # DNI solo como hash
        self.assertNotIn("3834000000", texto)        # sin telefono
        self.assertNotIn("maria@example.com", texto)
        self.assertNotIn("REC-001", texto)           # sin comprobante
        self.assertNotIn("2000", texto)              # sin monto
        self.assertEqual(salida["consulta"][0]["estado_cuota"], "al_dia")
        self.assertEqual(salida["consulta"][0]["cumple_dia"], 13)
        # La edad no se publica: el cumpleanos publico no lleva anio de nacimiento
        self.assertTrue(salida["cumpleanos"])
        self.assertNotIn("anio_nacimiento", salida["cumpleanos"][0])


if __name__ == "__main__":
    unittest.main()
