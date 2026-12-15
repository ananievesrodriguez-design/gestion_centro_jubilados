import os
import tempfile
import unittest
from datetime import date

from openpyxl import load_workbook

import crear_balance_plantilla as balance


class TestBalancePlantilla(unittest.TestCase):
    def test_genera_hoja_balance_con_formulas(self):
        with tempfile.TemporaryDirectory() as tmp:
            ruta = os.path.join(tmp, "Balance.xlsx")
            balance.crear(ruta)
            wb = load_workbook(ruta)
            ws = wb["Balance"]
            # Fechas del periodo en celdas amarillas editables
            self.assertIsInstance(ws["B2"].value, date)
            self.assertIsInstance(ws["B3"].value, date)
            # Resumen: saldo inicial / ingresos / egresos / cierre por SUMIFS sobre movimientos
            self.assertIn("SUMIFS(movimientos_caja!$F:$F", ws["B7"].value)
            self.assertIn('movimientos_caja!$C:$C,"Ingreso"', ws["B8"].value)
            self.assertIn('movimientos_caja!$C:$C,"Egreso"', ws["B9"].value)
            self.assertEqual(ws["B10"].value, "=B8-B9")          # saldo neto
            self.assertEqual(ws["B11"].value, "=B7+B10")         # saldo al cierre
            # Sin doble conteo: ingresos de movimientos excluye el espejo de cuotas
            # y suma cobro_cuotas en una sola linea
            self.assertIn('<>Cuota Social', ws["B8"].value)
            self.assertIn("SUMIFS(cobro_cuotas!$H:$H", ws["B8"].value)
            self.assertIn('<>Cuota Social', ws["H5"].value)
            etiquetas = [c.value for fila in ws.iter_rows(min_col=1, max_col=1) for c in fila]
            self.assertIn("Cuotas", etiquetas)
            # Cuotas desde cobro_cuotas
            self.assertIn("COUNTIFS(cobro_cuotas!$C:$C", ws["B12"].value)
            self.assertIn("SUMIFS(cobro_cuotas!$H:$H", ws["B13"].value)
            # Tabla mensual con EDATE y saldo acumulado que encadena
            formulas_mes = [ws.cell(row=r, column=2).value for r in range(17, 20)]
            self.assertTrue(all("EDATE($A" in f for f in formulas_mes))
            self.assertIn("$H$5", ws.cell(row=17, column=5).value)
            self.assertIn("E17+D18", ws.cell(row=18, column=5).value)


if __name__ == "__main__":
    unittest.main()
