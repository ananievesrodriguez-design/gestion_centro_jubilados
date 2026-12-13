"""Exporta la base PostgreSQL (Supabase) a un Excel listo para Google Sheets.

Uso (desde la carpeta del proyecto, con el venv activado o python del venv):
    venv\\Scripts\\python.exe exportar_supabase_a_excel.py              # version para Sheets (sin claves)
    venv\\Scripts\\python.exe exportar_supabase_a_excel.py --completo   # respaldo total (con hashes)

Genera en exportacion/:
  - centro_gestion_PRIVADO.xlsx : una pestana por tabla, SIN columna password
    ni tablas de WhatsApp/auth. Es el archivo que se sube al Drive del Centro
    y se abre con Google Sheets. Nunca compartirlo como "cualquiera con enlace".
  - respaldo_completo_PRIVADO.xlsx (solo con --completo): incluye hashes de
    claves y tablas internas. Guardarlo offline, nunca subirlo al Drive compartido
    ni a GitHub.

La conexion usa DATABASE_URL del archivo .env (no se imprime).
"""
import argparse
import os
import sys
from datetime import date, datetime, time
from decimal import Decimal

from dotenv import load_dotenv
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.utils import get_column_letter
from sqlalchemy import create_engine, text

TABLAS_GESTION = [
    "socios",
    "cobradores",
    "cobro_cuotas",
    "movimientos_caja",
    "novedades",
    "archivos_portal",
    "comision_directiva",
    "configuracion_cuotas",
    "configuracion_institucional",
]
COLUMNAS_EXCLUIDAS_GESTION = {"cobradores": {"password"}}
COLUMNAS_TEXTO = {"dni", "telefono", "email", "username", "nro_recibo", "archivo", "imagen"}

LEEME = [
    ["Centro de Jubilados - Gestion en Google Sheets (PRIVADO)"],
    [""],
    ["Este archivo contiene datos personales de socios. Subirlo solo al Drive del Centro"],
    ["y compartirlo SOLO con las cuentas de sede/administracion (Editor)."],
    ["NUNCA activar 'Cualquiera con el enlace' en este archivo."],
    [""],
    ["Pestanas: una por tabla (socios, cobro_cuotas, movimientos_caja, novedades,"],
    ["archivos_portal, comision_directiva, configuracion_cuotas, configuracion_institucional)."],
    [""],
    ["La web publica (GitHub Pages) NO lee esta planilla: lee docs/datos.json, generado"],
    ["con generar_datos_publicos.py. Ver MIGRACION_GOOGLE.md."],
    [""],
    ["Nota: no se exportaron claves de usuario (columna password) ni WhatsApp."],
]


def _valor_excel(valor):
    if isinstance(valor, Decimal):
        return float(valor)
    if isinstance(valor, datetime):
        return valor.replace(tzinfo=None)
    if isinstance(valor, (date, time)):
        return valor
    if isinstance(valor, (bytes, bytearray)):
        return valor.decode("utf-8", errors="replace")
    return valor


def _escribir_tabla(ws, columnas, filas):
    encabezado = PatternFill(fill_type=None)
    relleno = PatternFill(start_color="145B83", end_color="145B83", fill_type="solid")
    fuente = Font(bold=True, color="FFFFFF")
    for col_idx, columna in enumerate(columnas, start=1):
        celda = ws.cell(row=1, column=col_idx, value=columna)
        celda.fill = relleno
        celda.font = fuente
        celda.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    for fila_idx, fila in enumerate(filas, start=2):
        for col_idx, columna in enumerate(columnas, start=1):
            valor = _valor_excel(fila.get(columna))
            celda = ws.cell(row=fila_idx, column=col_idx, value=valor)
            if columna in COLUMNAS_TEXTO and valor is not None:
                celda.number_format = "@"
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = ws.dimensions if filas else f"A1:{get_column_letter(len(columnas))}1"
    for col_idx, columna in enumerate(columnas, start=1):
        ancho = 14
        for fila in filas[:200]:
            valor = fila.get(columna)
            if valor is not None:
                ancho = max(ancho, min(48, len(str(valor)) + 2))
        ws.column_dimensions[get_column_letter(col_idx)].width = ancho


def exportar(ruta_salida, completo):
    load_dotenv()
    database_url = os.getenv("DATABASE_URL")
    if not database_url:
        raise SystemExit("Falta DATABASE_URL en .env. Copia .env.example a .env y completalo.")
    engine = create_engine(database_url, connect_args={"connect_timeout": 15})
    wb = Workbook()
    wb.remove(wb.active)
    resumen = []
    with engine.connect() as conexion:
        if completo:
            tablas = [
                fila[0]
                for fila in conexion.execute(text(
                    "SELECT table_name FROM information_schema.tables "
                    "WHERE table_schema='public' ORDER BY table_name"
                ))
            ]
        else:
            wb.create_sheet("LEEME")
            ws_leeme = wb["LEEME"]
            for i, linea in enumerate(LEEME, start=1):
                ws_leeme.cell(row=i, column=1, value=linea[0])
            ws_leeme.column_dimensions["A"].width = 110
            ws_leeme.sheet_properties.tabColor = "E3A72F"
            tablas = TABLAS_GESTION
        for tabla in tablas:
            columnas = [
                fila[0]
                for fila in conexion.execute(text(
                    "SELECT column_name FROM information_schema.columns "
                    "WHERE table_schema='public' AND table_name=:tabla "
                    "ORDER BY ordinal_position"
                ), {"tabla": tabla}).all()
            ]
            if not completo:
                excluidas = COLUMNAS_EXCLUIDAS_GESTION.get(tabla, set())
                columnas = [c for c in columnas if c not in excluidas]
            if not columnas:
                continue
            orden = "id" if "id" in columnas else columnas[0]
            filas = conexion.execute(
                text(f'SELECT {", ".join(columnas)} FROM "{tabla}" ORDER BY "{orden}"')
            ).mappings().all()
            ws = wb.create_sheet(tabla[:31])
            _escribir_tabla(ws, columnas, filas)
            resumen.append((tabla, len(filas)))
            print(f"  {tabla}: {len(filas)} filas")
    os.makedirs(os.path.dirname(os.path.abspath(ruta_salida)), exist_ok=True)
    wb.save(ruta_salida)
    print(f"\nGuardado: {ruta_salida}")
    return resumen


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--completo", action="store_true",
                        help="Respaldo total con hashes de claves (no subir al Drive compartido).")
    parser.add_argument("--salida", default=None)
    args = parser.parse_args()
    salida = args.salida or os.path.join(
        os.path.dirname(os.path.abspath(__file__)), "exportacion",
        "respaldo_completo_PRIVADO.xlsx" if args.completo else "centro_gestion_PRIVADO.xlsx",
    )
    print("Exportando desde Supabase/PostgreSQL ...")
    try:
        exportar(salida, args.completo)
    except Exception as error:
        print(f"\nERROR al exportar: {type(error).__name__}: {error}")
        print("Si el proyecto esta pausado, entralo desde supabase.com y espera a que despierte, luego reintenta.")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
