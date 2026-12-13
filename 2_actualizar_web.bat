@echo off
REM Regenera docs/ desde el Excel descargado del Google Sheet de gestion.
REM 1) En Sheets: Archivo - Descargar - Microsoft Excel (.xlsx)
REM 2) Guardarlo como exportacion\centro_gestion_PRIVADO.xlsx
REM 3) Doble clic a este archivo. Al terminar: git add docs, commit y push.
setlocal
cd /d "%~dp0"
set "PY=venv\Scripts\python.exe"
if not exist "%PY%" set "PY=py -3.12"
if not exist "exportacion\centro_gestion_PRIVADO.xlsx" (
  echo No se encontro exportacion\centro_gestion_PRIVADO.xlsx
  echo Descargalo desde Google Sheets y guardalo con ese nombre.
  pause
  exit /b 1
)
%PY% generar_datos_publicos.py --excel exportacion\centro_gestion_PRIVADO.xlsx || goto :error
echo.
echo Web regenerada en docs\. Ahora:
echo   git add docs
echo   git commit -m "Actualizar portal desde Sheets"
echo   git push
pause
exit /b 0
:error
echo.
echo ERROR al generar los datos. Revisa el mensaje de arriba.
pause
exit /b 1
