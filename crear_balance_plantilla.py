"""Crea una pestaña 'Balance' lista para importar en el Google Sheet de gestion.

Uso:
    venv\\Scripts\\python.exe crear_balance_plantilla.py
    -> exportacion/Balance_para_importar.xlsx

En Google Sheets: Archivo -> Importar -> Subir ese archivo -> "Insertar hoja(s) nueva(s)".
Las celdas amarillas (Desde/Hasta) cambian el resumen del periodo; las tablas
mensuales y por categoria se recalculan solas con SUMIFS sobre las pestañas
'movimientos_caja' y 'cobro_cuotas'. No requiere Apps Script ni la pagina web.

Si el Excel de gestion local existe, el rango de meses se adapta a sus fechas.
"""
import argparse
import os
import sys
from datetime import date, datetime

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

RAIZ = os.path.dirname(os.path.abspath(__file__))
AZUL = PatternFill(start_color="145B83", end_color="145B83", fill_type="solid")
AZUL_CLARO = PatternFill(start_color="EDF4F6", end_color="EDF4F6", fill_type="solid")
AMARILLO = PatternFill(start_color="FFF3B0", end_color="FFF3B0", fill_type="solid")
FUENTE_TITULO = Font(bold=True, color="FFFFFF", size=14)
FUENTE_HEADER = Font(bold=True, color="FFFFFF")
FUENTE_NEGRITA = Font(bold=True)
BORDE = Border(bottom=Side(style="thin", color="D9E2E8"))
MONEDA = '"$"#,##0.00'
FECHA = "dd/mm/yyyy"
MES = "mmmm yyyy"

CAT_INGRESOS = ["Varios", "Donaciones", "Subsidios",
                "Alquiler de Salón", "Eventos / Agasajos", "Servicios", "Intereses / Otros"]
CAT_EGRESOS = ["Servicios", "Varios", "Eventos / Agasajos", "Mantenimiento / Refacciones",
               "Gastos Operativos", "Librería e Impresiones", "Artículos de Limpieza",
               "Gastos Bancarios / Varios"]


def _rango_meses():
    """(primer dia del primer mes, primer dia del ultimo mes) segun el Excel local o el ano en curso."""
    hoy = date.today()
    primero = date(hoy.year, 1, 1)
    ultimo = date(hoy.year, hoy.month, 1)
    ruta = os.path.join(RAIZ, "exportacion", "centro_gestion_PRIVADO.xlsx")
    if os.path.isfile(ruta):
        try:
            wb = load_workbook(ruta, read_only=True, data_only=True)
            ws = wb["movimientos_caja"]
            filas = ws.iter_rows(values_only=True)
            encabezado = list(next(filas))
            idx_fecha = encabezado.index("fecha")
            fechas = []
            for fila in filas:
                valor = fila[idx_fecha]
                if isinstance(valor, datetime):
                    fechas.append(valor.date())
                elif isinstance(valor, date):
                    fechas.append(valor)
            if fechas:
                primero = date(min(fechas).year, min(fechas).month, 1)
                ultimo = date(max(ultimo, date(max(fechas).year, max(fechas).month, 1)).year,
                              max(ultimo, date(max(fechas).year, max(fechas).month, 1)).month, 1)
        except Exception:
            pass
    return primero, ultimo


def _meses(primero, ultimo):
    resultado = []
    anio, mes = primero.year, primero.month
    while (anio, mes) <= (ultimo.year, ultimo.month):
        resultado.append(date(anio, mes, 1))
        mes += 1
        if mes > 12:
            mes, anio = 1, anio + 1
    return resultado


def _header(ws, fila, textos):
    for col, texto in enumerate(textos, start=1):
        celda = ws.cell(row=fila, column=col, value=texto)
        celda.fill = AZUL
        celda.font = FUENTE_HEADER
        celda.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)


def crear(ruta_salida):
    hoy = date.today()
    desde_defecto = date(hoy.year, 1, 1)
    primero, ultimo = _rango_meses()
    meses = _meses(primero, ultimo)

    wb = Workbook()
    ws = wb.active
    ws.title = "Balance"
    ws.sheet_properties.tabColor = "145B83"

    ws.merge_cells("A1:F1")
    titulo = ws["A1"]
    titulo.value = "Balance rápido — Centro de Jubilados y Pensionados Nacionales El Alto"
    titulo.font = FUENTE_TITULO
    titulo.fill = AZUL
    titulo.alignment = Alignment(vertical="center")
    ws.row_dimensions[1].height = 26

    ws["A2"] = "Desde (elegir):"
    ws["A2"].font = FUENTE_NEGRITA
    ws["B2"] = desde_defecto
    ws["B2"].number_format = FECHA
    ws["B2"].fill = AMARILLO
    ws["B2"].border = BORDE
    ws["A3"] = "Hasta (elegir):"
    ws["A3"].font = FUENTE_NEGRITA
    ws["B3"] = hoy
    ws["B3"].number_format = FECHA
    ws["B3"].fill = AMARILLO
    ws["B3"].border = BORDE
    ws.merge_cells("C2:F3")
    ws["C2"] = ("Cambiá las fechas amarillas y el resumen del período se recalcula solo. "
                "La tabla mensual no depende de esas fechas.")
    ws["C2"].alignment = Alignment(wrap_text=True, vertical="center")

    fila = 5
    ws.cell(row=fila, column=1, value="Resumen del período").font = FUENTE_NEGRITA
    fila += 1
    _header(ws, fila, ["Indicador", "Monto"])
    fila += 1
    mov, cob = "movimientos_caja", "cobro_cuotas"
    # Modelo de una sola fuente: las cuotas viven SOLO en cobro_cuotas y se
    # suman aca en una linea; de movimientos_caja se toman los ingresos que
    # NO son cuota (se excluyen las filas espejo "Cuota Social"/"Inscripción",
    # existan todavia en la hoja o ya se hayan limpiado).
    resumen = [
        ("Saldo inicial (antes del \"Desde\")",
         f'=SUMIFS({mov}!$F:$F,{mov}!$B:$B,"<"&$B$2,{mov}!$C:$C,"Ingreso",{mov}!$D:$D,"<>Cuota Social",{mov}!$D:$D,"<>Inscripción")'
         f'-SUMIFS({mov}!$F:$F,{mov}!$B:$B,"<"&$B$2,{mov}!$C:$C,"Egreso")'
         f'+SUMIFS({cob}!$H:$H,{cob}!$C:$C,"<"&$B$2,{cob}!$K:$K,"PAGADO")', MONEDA),
        ("Total ingresos del período (otros ingresos + cuotas)",
         f'=SUMIFS({mov}!$F:$F,{mov}!$B:$B,">="&$B$2,{mov}!$B:$B,"<="&$B$3,{mov}!$C:$C,"Ingreso",{mov}!$D:$D,"<>Cuota Social",{mov}!$D:$D,"<>Inscripción")'
         f'+SUMIFS({cob}!$H:$H,{cob}!$C:$C,">="&$B$2,{cob}!$C:$C,"<="&$B$3,{cob}!$K:$K,"PAGADO")', MONEDA),
        ("Total egresos del período",
         f'=SUMIFS({mov}!$F:$F,{mov}!$B:$B,">="&$B$2,{mov}!$B:$B,"<="&$B$3,{mov}!$C:$C,"Egreso")', MONEDA),
        ("Saldo neto del período", None, MONEDA),       # = ingresos - egresos (fila siguiente abajo)
        ("Saldo al cierre (inicial + neto)", None, MONEDA),
        ("Cuotas cobradas en el período (cantidad)",
         f'=COUNTIFS({cob}!$C:$C,">="&$B$2,{cob}!$C:$C,"<="&$B$3,{cob}!$K:$K,"PAGADO")', "#,##0"),
        ("Cuotas cobradas en el período (monto)",
         f'=SUMIFS({cob}!$H:$H,{cob}!$C:$C,">="&$B$2,{cob}!$C:$C,"<="&$B$3,{cob}!$K:$K,"PAGADO")', MONEDA),
    ]
    fila_inicial = fila
    for i, (etiqueta, formula, formato) in enumerate(resumen):
        ws.cell(row=fila, column=1, value=etiqueta)
        celda = ws.cell(row=fila, column=2)
        if formula:
            celda.value = formula
        elif i == 3:  # saldo neto
            celda.value = f"=B{fila_inicial + 1}-B{fila_inicial + 2}"
        else:          # saldo al cierre
            celda.value = f"=B{fila_inicial}+B{fila_inicial + 3}"
        celda.number_format = formato
        celda.font = FUENTE_NEGRITA if i in (3, 4) else Font()
        if i % 2 == 0:
            ws.cell(row=fila, column=1).fill = AZUL_CLARO
            celda.fill = AZUL_CLARO
        fila += 1

    fila += 1
    ws.cell(row=fila, column=1, value="Ingresos y egresos por mes").font = FUENTE_NEGRITA
    fila += 1
    _header(ws, fila, ["Mes", "Ingresos", "Egresos", "Saldo del mes", "Saldo acumulado"])
    fila += 1
    fila_primer_mes = fila
    # Saldo antes del primer mes listado, en H (visible, ayuda a auditar el acumulado)
    ws["G5"] = "Saldo antes del primer mes"
    ws["G5"].font = FUENTE_NEGRITA
    ws["H5"] = (f'=SUMIFS({mov}!$F:$F,{mov}!$B:$B,"<"&$A${fila_primer_mes},{mov}!$C:$C,"Ingreso",{mov}!$D:$D,"<>Cuota Social",{mov}!$D:$D,"<>Inscripción")'
                f'-SUMIFS({mov}!$F:$F,{mov}!$B:$B,"<"&$A${fila_primer_mes},{mov}!$C:$C,"Egreso")'
                f'+SUMIFS({cob}!$H:$H,{cob}!$C:$C,"<"&$A${fila_primer_mes},{cob}!$K:$K,"PAGADO")')
    ws["H5"].number_format = MONEDA
    for mes in meses:
        celda_mes = ws.cell(row=fila, column=1, value=mes)
        celda_mes.number_format = MES
        ws.cell(row=fila, column=2).value = (
            f'=SUMIFS({mov}!$F:$F,{mov}!$B:$B,">="&$A{fila},{mov}!$B:$B,"<"&EDATE($A{fila},1),{mov}!$C:$C,"Ingreso",{mov}!$D:$D,"<>Cuota Social",{mov}!$D:$D,"<>Inscripción")'
            f'+SUMIFS({cob}!$H:$H,{cob}!$C:$C,">="&$A{fila},{cob}!$C:$C,"<"&EDATE($A{fila},1),{cob}!$K:$K,"PAGADO")')
        ws.cell(row=fila, column=3).value = (
            f'=SUMIFS({mov}!$F:$F,{mov}!$B:$B,">="&$A{fila},{mov}!$B:$B,"<"&EDATE($A{fila},1),{mov}!$C:$C,"Egreso")')
        ws.cell(row=fila, column=4).value = f"=B{fila}-C{fila}"
        if fila == fila_primer_mes:
            ws.cell(row=fila, column=5).value = f"=$H$5+D{fila}"
        else:
            ws.cell(row=fila, column=5).value = f"=E{fila - 1}+D{fila}"
        for col in (2, 3, 4, 5):
            ws.cell(row=fila, column=col).number_format = MONEDA
        if fila % 2 == 0:
            for col in range(1, 6):
                ws.cell(row=fila, column=col).fill = AZUL_CLARO
        fila += 1
    fila_ultimo_mes = fila - 1

    fila += 1
    def tabla_categorias(titulo_seccion, categorias, tipo):
        nonlocal fila
        ws.cell(row=fila, column=1, value=titulo_seccion).font = FUENTE_NEGRITA
        fila += 1
        _header(ws, fila, ["Categoría", "Cantidad", "Subtotal"])
        fila += 1
        if tipo == "Ingreso":
            # Las cuotas van en una sola linea, desde cobro_cuotas.
            ws.cell(row=fila, column=1, value="Cuotas").font = FUENTE_NEGRITA
            ws.cell(row=fila, column=2).value = (
                f'=COUNTIFS({cob}!$C:$C,">="&$B$2,{cob}!$C:$C,"<="&$B$3,{cob}!$K:$K,"PAGADO")')
            ws.cell(row=fila, column=2).number_format = "#,##0"
            ws.cell(row=fila, column=3).value = (
                f'=SUMIFS({cob}!$H:$H,{cob}!$C:$C,">="&$B$2,{cob}!$C:$C,"<="&$B$3,{cob}!$K:$K,"PAGADO")')
            ws.cell(row=fila, column=3).number_format = MONEDA
            ws.cell(row=fila, column=3).font = FUENTE_NEGRITA
            fila += 1
        for categoria in categorias:
            ws.cell(row=fila, column=1, value=categoria)
            ws.cell(row=fila, column=2).value = (
                f'=COUNTIFS({mov}!$B:$B,">="&$B$2,{mov}!$B:$B,"<="&$B$3,'
                f'{mov}!$C:$C,"{tipo}",{mov}!$D:$D,$A{fila})')
            ws.cell(row=fila, column=2).number_format = "#,##0"
            ws.cell(row=fila, column=3).value = (
                f'=SUMIFS({mov}!$F:$F,{mov}!$B:$B,">="&$B$2,{mov}!$B:$B,"<="&$B$3,'
                f'{mov}!$C:$C,"{tipo}",{mov}!$D:$D,$A{fila})')
            ws.cell(row=fila, column=3).number_format = MONEDA
            fila += 1
        fila += 1

    tabla_categorias("Ingresos por categoría (en el período)", CAT_INGRESOS, "Ingreso")
    tabla_categorias("Egresos por categoría (en el período)", CAT_EGRESOS, "Egreso")

    nota = fila
    ws.merge_cells(start_row=nota, start_column=1, end_row=nota + 2, end_column=6)
    ws.cell(row=nota, column=1).value = (
        "Notas: las cuotas viven solo en cobro_cuotas y aca se suman en una linea; de movimientos_caja "
        "se toman los ingresos/egresos que no son cuota (las filas espejo viejas categorias Cuota Social/"
        "Inscripción se excluyen de las formulas). Para agregar meses, copiá hacia abajo la última fila "
        "de la tabla mensual con sus fórmulas. Categorías nuevas se agregan como fila nueva en su tabla."
    )
    ws.cell(row=nota, column=1).alignment = Alignment(wrap_text=True, vertical="top")

    anchos = {"A": 38, "B": 18, "C": 18, "D": 18, "E": 20, "F": 14, "G": 24, "H": 18}
    for letra, ancho in anchos.items():
        ws.column_dimensions[letra].width = ancho
    ws.freeze_panes = "A6"
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.page_setup.orientation = "portrait"
    ws.print_title_rows = "1:6"

    os.makedirs(os.path.dirname(os.path.abspath(ruta_salida)), exist_ok=True)
    wb.save(ruta_salida)
    return {"meses": (meses[0], meses[-1]), "filas_mes": (fila_primer_mes, fila_ultimo_mes)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--salida", default=os.path.join(RAIZ, "exportacion", "Balance_para_importar.xlsx"))
    args = parser.parse_args()
    info = crear(args.salida)
    print(f"OK -> {args.salida}")
    print(f"  meses: {info['meses'][0]:%m/%Y} a {info['meses'][1]:%m/%Y} "
          f"(filas {info['filas_mes'][0]}-{info['filas_mes'][1]})")
    print("  Importar en Google Sheets: Archivo -> Importar -> Subir -> Insertar hoja(s) nueva(s).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
