"""Genera docs/datos.json (datos PUBLICOS y sanitizados) para GitHub Pages.

Fuente de datos (--desde-db por defecto, o --excel):
  python generar_datos_publicos.py
  python generar_datos_publicos.py --excel exportacion\\centro_gestion_PRIVADO.xlsx

Modo --desde-db: lee PostgreSQL/Supabase con DATABASE_URL (.env).
Modo --excel:    lee el Excel descargado del Google Sheet de gestion
                 (flujo futuro: sede edita el Sheet -> lo descarga como .xlsx
                  -> ejecuta este script -> sube docs/ a GitHub).

Que incluye (y que NO):
  Incluye: institucion, novedades activas, comision vigente, cumpleanos
           (nombre de pila + apellido, dia/mes de nacimiento para que la web
           calcule hoy/mes; SIN anio, la edad no se publica), documentos y
           fotos del portal, y la consulta minima por socio ("al dia/debe"
           + ultimos 5 periodos).
  NO incluye: DNI en claro (solo sha256), telefonos, emails, direcciones,
           montos, nro de recibo, cobradores, claves, ni datos de caja.

Tambien copia fotos/documentos locales (static/...) a docs/img y docs/documentos
cuando existen. Las imagenes en Supabase Storage se referencian por su URL publica.
Si en el Excel el campo imagen/archivo ya es una URL http(s) (Drive), se usa tal cual.
"""
import argparse
import hashlib
import json
import os
import re
import shutil
import sys
from datetime import date, datetime
from decimal import Decimal

RAIZ = os.path.dirname(os.path.abspath(__file__))
DOCS = os.path.join(RAIZ, "docs")

MESES = {p: i for i, p in enumerate(
    ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"], start=1)}

ORDEN_CARGOS = ["Presidente", "Secretaria", "Tesorera", "Vocal titular 1", "Vocal titular 2",
                "Vocal suplente 1", "Vocal suplente 2", "Revisor de cuentas titular",
                "Revisor de cuentas suplente"]


def _str(valor):
    if valor is None:
        return ""
    return str(valor).strip()


def _bool(valor):
    if isinstance(valor, bool):
        return valor
    return _str(valor).lower() in {"true", "1", "si", "sí", "x", "verdadero"}


def _fecha(valor):
    """Devuelve date o None desde date/datetime/str (YYYY-MM-DD o DD/MM/YYYY)."""
    if isinstance(valor, datetime):
        return valor.date()
    if isinstance(valor, date):
        return valor
    texto = _str(valor)[:10]
    if not texto:
        return None
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y"):
        try:
            return datetime.strptime(texto, fmt).date()
        except ValueError:
            continue
    return None


def _periodos_cubiertos(cobro, hoy=None):
    """Replica simplificada de routes/socios.py:_periodos_cubiertos."""
    periodo = _str(cobro.get("periodo")).lower()
    try:
        anio = int(cobro.get("anio")) if cobro.get("anio") not in (None, "") else None
    except (TypeError, ValueError):
        anio = None
    if not anio:
        fc = _fecha(cobro.get("fecha_cobro"))
        anio = fc.year if fc else None
    anio_en_periodo = re.search(r"\b(?:19|20)\d{2}\b", periodo)
    if anio_en_periodo:
        anio = int(anio_en_periodo.group())
    try:
        mes = int(cobro.get("mes")) if cobro.get("mes") not in (None, "") else None
    except (TypeError, ValueError):
        mes = None
    if mes and 1 <= mes <= 12 and anio:
        return {(anio, mes)}
    mes_num = next((n for pref, n in MESES.items() if periodo.startswith(pref)), None)
    if mes_num and anio:
        return {(anio, mes_num)}
    if not anio:
        return set()
    if any(p in periodo for p in ("anual", "año", "ano", "completo")):
        return {(anio, m) for m in range(1, 13)}
    if "semestre" in periodo:
        if "segundo" in periodo or re.search(r"\b2(?:do|°|º)?\s*semestre\b", periodo) \
                or re.search(r"\bsemestre\s*2\b", periodo):
            return {(anio, m) for m in range(7, 13)}
        if "primer" in periodo or re.search(r"\b1(?:er|ro|°|º)?\s*semestre\b", periodo) \
                or re.search(r"\bsemestre\s*1\b", periodo):
            return {(anio, m) for m in range(1, 7)}
    return set()


def resumen_cuota(cobros_socio, estado_socio, hoy):
    """Devuelve estado_cuota ('al_dia'|'debe'|'sin_pagos'|'vitalicio') y detalle."""
    if _str(estado_socio).lower() == "vitalicio":
        return "vitalicio", ""
    cubiertos = set()
    for cobro in cobros_socio:
        cubiertos |= _periodos_cubiertos(cobro, hoy)
    if not cubiertos:
        return "sin_pagos", "No registramos pagos todavía. Consultá en secretaría."
    if (hoy.year, hoy.month) in cubiertos:
        meses_es = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
                    "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"]
        return "al_dia", f"Cuota de {meses_es[hoy.month - 1]} {hoy.year} registrada."
    ultimo = max(cubiertos)
    # primer mes sin cubrir del ano actual (o el ultimo cubierto si debe de antes)
    faltantes = [(hoy.year, m) for m in range(1, hoy.month + 1)
                 if (hoy.year, m) not in cubiertos]
    desde = faltantes[0] if faltantes else ultimo
    nombre_mes = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
                  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"][desde[1] - 1]
    return "debe", f"Último período cubierto: {ultimo[1]:02d}/{ultimo[0]}. Debe desde {nombre_mes} {desde[0]}."


def url_storage(ruta):
    from dotenv import load_dotenv
    load_dotenv()
    base = _str(os.getenv("SUPABASE_URL")).rstrip("/")
    bucket = _str(os.getenv("SUPABASE_PORTAL_BUCKET")) or "portal-media"
    if base and ruta and ".." not in ruta:
        return f"{base}/storage/v1/object/public/{bucket}/{ruta}"
    return None


def descargar_a_docs(url, carpeta_web):
    """Descarga una imagen publica de Storage a docs/ para no depender de Supabase.
    Si falla (proyecto pausado), devuelve la URL remota tal cual."""
    import urllib.request
    nombre = os.path.basename(url.split("?")[0]) or "archivo.jpg"
    destino_dir = os.path.join(DOCS, carpeta_web)
    destino = os.path.join(destino_dir, nombre)
    if os.path.isfile(destino):
        return f"{carpeta_web}/{nombre}"
    try:
        os.makedirs(destino_dir, exist_ok=True)
        with urllib.request.urlopen(url, timeout=20) as respuesta:
            with open(destino, "wb") as salida:
                salida.write(respuesta.read())
        return f"{carpeta_web}/{nombre}"
    except Exception as error:
        print(f"  AVISO: no se pudo descargar {nombre} ({type(error).__name__}); se usa URL remota.")
        return url


def resolver_archivo(valor, carpeta_local, carpeta_web, prefijos_storage):
    """Devuelve URL/ruta web para una imagen o documento. Copia el archivo local si existe."""
    texto = _str(valor)
    if not texto:
        return None
    if texto.startswith(("http://", "https://")):
        return texto
    if any(texto.startswith(p) for p in prefijos_storage):
        remoto = url_storage(texto)
        return descargar_a_docs(remoto, carpeta_web) if remoto else None
    nombre = os.path.basename(texto)
    origen = os.path.join(RAIZ, carpeta_local, nombre)
    if os.path.isfile(origen):
        destino_dir = os.path.join(DOCS, carpeta_web)
        os.makedirs(destino_dir, exist_ok=True)
        shutil.copy2(origen, os.path.join(destino_dir, nombre))
        return f"{carpeta_web}/{nombre}"
    return None


def cargar_desde_db():
    from dotenv import load_dotenv
    from sqlalchemy import create_engine, text
    load_dotenv()
    engine = create_engine(os.getenv("DATABASE_URL"), connect_args={"connect_timeout": 15})
    datos = {}
    with engine.connect() as c:
        datos["socios"] = [dict(r) for r in c.execute(text("SELECT * FROM socios")).mappings()]
        datos["cobro_cuotas"] = [dict(r) for r in c.execute(text(
            "SELECT * FROM cobro_cuotas WHERE LOWER(COALESCE(estado,'pagado'))='pagado' "
            "OR estado IS NULL ORDER BY fecha_cobro DESC, id DESC")).mappings()]
        datos["novedades"] = [dict(r) for r in c.execute(text(
            "SELECT * FROM novedades WHERE activa IS TRUE "
            "ORDER BY orden DESC, fecha_publicacion DESC LIMIT 6")).mappings()]
        datos["archivos_portal"] = [dict(r) for r in c.execute(text(
            "SELECT * FROM archivos_portal WHERE activa IS TRUE "
            "ORDER BY tipo, orden DESC, fecha_subida DESC")).mappings()]
        datos["comision_directiva"] = []
        try:
            datos["comision_directiva"] = [dict(r) for r in c.execute(text(
                "SELECT cd.*, s.apellido, s.nombre, s.estado AS estado_socio "
                "FROM comision_directiva cd JOIN socios s ON s.id=cd.socio_id")).mappings()]
        except Exception:
            pass
        datos["logo_storage"] = None
        try:
            datos["logo_storage"] = c.execute(text(
                "SELECT logo_storage_path FROM configuracion_institucional WHERE id=1"
            )).scalar_one_or_none()
        except Exception:
            pass
    return datos


def cargar_desde_excel(ruta):
    from openpyxl import load_workbook
    wb = load_workbook(ruta, read_only=True, data_only=True)
    datos = {"logo_storage": None}
    for hoja in wb.sheetnames:
        ws = wb[hoja]
        filas = list(ws.iter_rows(values_only=True))
        if not filas:
            datos[hoja] = []
            continue
        columnas = [_str(c).lower() for c in filas[0]]
        datos[hoja] = [
            {col: val for col, val in zip(columnas, fila)} for fila in filas[1:]
            if any(v not in (None, "") for v in fila)
        ]
    cfg = datos.get("configuracion_institucional") or []
    if cfg and cfg[0].get("logo_storage_path"):
        datos["logo_storage"] = _str(cfg[0]["logo_storage_path"])
    # En el Excel las novedades/archivos pueden venir sin filtrar:
    datos["novedades"] = [n for n in datos.get("novedades", []) if _bool(n.get("activa"))][:6]
    datos["archivos_portal"] = [a for a in datos.get("archivos_portal", []) if _bool(a.get("activa"))]
    datos["cobro_cuotas"] = [
        x for x in datos.get("cobro_cuotas", [])
        if _str(x.get("estado")).lower() in ("pagado", "") or x.get("estado") is None
    ]
    return datos


def institucion_desde_json():
    ruta = os.path.join(RAIZ, "config_institucion.json")
    base = {"nombre": "Centro de Jubilados y Pensionados Nacionales El Alto",
            "subtitulo": "", "direccion": "", "ciudad_provincia": "",
            "telefono": "", "email": ""}
    if os.path.isfile(ruta):
        try:
            con_json = json.load(open(ruta, encoding="utf-8"))
            inst = con_json.get("institucion", {})
            for clave in base:
                if inst.get(clave):
                    base[clave] = inst[clave]
        except Exception:
            pass
    return base


def construir(datos):
    hoy = date.today()
    institucion = institucion_desde_json()

    logo_url = None
    if datos.get("logo_storage"):
        remoto = url_storage(datos["logo_storage"])
        logo_url = descargar_a_docs(remoto, "img") if remoto else None
    if not logo_url:
        logo_url = resolver_archivo("logo_institucional.jpg", "static/img", "img", [])
    institucion["logo_url"] = logo_url
    # telefono/email institucionales: solo si estan en config (no datos de socios)
    institucion_publica = {k: institucion[k] for k in
                           ("nombre", "subtitulo", "direccion", "ciudad_provincia", "telefono", "email", "logo_url")}

    novedades = []
    for n in datos.get("novedades", []):
        novedades.append({
            "titulo": _str(n.get("titulo")),
            "contenido": _str(n.get("contenido")),
            "fecha": (_fecha(n.get("fecha_publicacion")) or hoy).strftime("%d/%m/%Y"),
            "imagen_url": resolver_archivo(n.get("imagen"), "static/img/novedades",
                                           "img/novedades", ["novedades/"]),
        })

    socios = datos.get("socios", [])
    socios_por_id = {}
    for s in socios:
        sid = s.get("id")
        socios_por_id[sid] = s
        # Excel puede traer id como texto numerico
        try:
            socios_por_id[int(sid)] = s
        except (TypeError, ValueError):
            pass

    cumple = []
    for s in socios:
        if _str(s.get("estado")).lower() not in ("activo", "vitalicio"):
            continue
        fn = _fecha(s.get("fecha_nacimiento"))
        if not fn:
            continue
        cumple.append({
            "nombre": f"{_str(s.get('apellido')).upper()}, {_str(s.get('nombre'))}".strip(", "),
            "dia": fn.day, "mes": fn.month,  # sin anio: la edad no se publica
        })
    cumple.sort(key=lambda x: (x["mes"], x["dia"], x["nombre"]))

    orden_cargo = {c.casefold(): i for i, c in enumerate(ORDEN_CARGOS)}
    comision = []
    for cd in datos.get("comision_directiva", []):
        socio = socios_por_id.get(cd.get("socio_id")) or {}
        try:
            socio = socios_por_id.get(int(cd.get("socio_id")), socio)
        except (TypeError, ValueError):
            pass
        fi, ff = _fecha(cd.get("fecha_inicio")), _fecha(cd.get("fecha_fin"))
        if fi and fi > hoy:
            continue
        if ff and ff < hoy:
            continue
        apellido = cd.get("apellido") or socio.get("apellido")
        nombre = cd.get("nombre") or socio.get("nombre")
        if not apellido:
            continue
        comision.append({
            "cargo": _str(cd.get("cargo")),
            "nombre": f"{_str(apellido).upper()}, {_str(nombre)}".strip(", "),
        })
    comision.sort(key=lambda x: (orden_cargo.get(x["cargo"].casefold(), 99), x["nombre"]))

    archivos = {"estatuto": [], "memoria_balance": [], "fotos": []}
    for a in datos.get("archivos_portal", []):
        tipo = _str(a.get("tipo")).lower()
        if tipo == "foto":
            url = resolver_archivo(a.get("archivo"), "static/fotos_portal",
                                   "img/fotos_portal", ["fotos/"])
            if url:
                archivos["fotos"].append({"titulo": _str(a.get("titulo")),
                                          "descripcion": _str(a.get("descripcion")), "url": url})
        elif tipo in ("estatuto", "memoria_balance"):
            url = resolver_archivo(a.get("archivo"), "static/documentos", "documentos", [])
            archivos[tipo].append({"titulo": _str(a.get("titulo")), "url": url})

    cobros_por_socio = {}
    for cobro in datos.get("cobro_cuotas", []):
        sid = cobro.get("socio_id")
        for clave in (sid, _int_or_none(sid)):
            if clave is not None:
                cobros_por_socio.setdefault(clave, []).append(cobro)

    consulta = []
    for s in socios:
        dni_digitos = re.sub(r"\D", "", _str(s.get("dni")))
        if not dni_digitos:
            continue
        sid = s.get("id")
        cobros = cobros_por_socio.get(sid) or cobros_por_socio.get(_int_or_none(sid)) or []
        estado_cuota, detalle = resumen_cuota(cobros, s.get("estado"), hoy)
        ultimos = []
        for cobro in _ordenar_cobros(cobros)[:5]:
            fc = _fecha(cobro.get("fecha_cobro"))
            periodo = _str(cobro.get("periodo")) or (
                f"{_str(cobro.get('mes')).zfill(2)}/{cobro.get('anio')}" if cobro.get("mes") else "-")
            ultimos.append({"fecha": fc.strftime("%d/%m/%Y") if fc else "-",
                            "periodo": periodo})
        nro = s.get("nro_socio") or sid
        fn = _fecha(s.get("fecha_nacimiento"))
        consulta.append({
            "nro_socio": _str(nro),
            "dni_hash": hashlib.sha256(dni_digitos.encode()).hexdigest(),
            "cumple_dia": fn.day if fn else None,
            "cumple_mes": fn.month if fn else None,
            "primer_nombre": _str(s.get("nombre")).split()[0].title() if _str(s.get("nombre")) else "",
            "estado_socio": _str(s.get("estado")) or "Activo",
            "estado_cuota": estado_cuota,
            "detalle_cuota": detalle,
            "ultimos_pagos": ultimos,
        })

    return {
        "generado_en": hoy.isoformat(),
        "institucion": institucion_publica,
        "novedades": novedades,
        "cumpleanos": cumple,
        "comision": comision,
        "archivos": archivos,
        "consulta": consulta,
    }


def _int_or_none(valor):
    try:
        return int(valor)
    except (TypeError, ValueError):
        return None


def _ordenar_cobros(cobros):
    def clave(c):
        fc = _fecha(c.get("fecha_cobro")) or date.min
        return (fc, _int_or_none(c.get("id")) or 0)
    return sorted(cobros, key=clave, reverse=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    grupo = parser.add_mutually_exclusive_group()
    grupo.add_argument("--desde-db", action="store_true", help="Leer de PostgreSQL/Supabase (defecto).")
    grupo.add_argument("--excel", default=None, help="Leer de un .xlsx (descarga del Google Sheet).")
    parser.add_argument("--salida", default=os.path.join(DOCS, "datos.json"))
    args = parser.parse_args()
    try:
        datos = cargar_desde_excel(args.excel) if args.excel else cargar_desde_db()
    except Exception as error:
        print(f"ERROR al leer datos: {type(error).__name__}: {error}")
        print("Si Supabase esta pausado, despertalo en supabase.com y reintenta, "
              "o usa --excel con una descarga previa.")
        return 1
    os.makedirs(DOCS, exist_ok=True)
    salida = construir(datos)
    with open(args.salida, "w", encoding="utf-8") as f:
        json.dump(salida, f, ensure_ascii=False, indent=2)
    print(f"OK -> {args.salida}")
    print(f"  novedades={len(salida['novedades'])} cumpleanos={len(salida['cumpleanos'])} "
          f"comision={len(salida['comision'])} consulta={len(salida['consulta'])} "
          f"fotos={len(salida['archivos']['fotos'])} docs={len(salida['archivos']['estatuto'])}"
          f"+{len(salida['archivos']['memoria_balance'])}")
    sin_imagen = sum(1 for n in salida["novedades"] if not n["imagen_url"])
    if sin_imagen:
        print(f"  AVISO: {sin_imagen} novedad(es) sin imagen local (se muestra sin imagen).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
