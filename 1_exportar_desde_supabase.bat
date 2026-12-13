@echo off
REM Exporta Supabase -> Excel de gestion y regenera el portal publico (docs/).
REM Requiere .env con DATABASE_URL y que Supabase este despierto.
setlocal
cd /d "%~dp0"
set "PY=venv\Scripts\python.exe"
if not exist "%PY%" set "PY=py -3.12"
%PY% exportar_supabase_a_excel.py || goto :error
%PY% generar_datos_publicos.py || goto :error
echo.
echo Listo. Excel en exportacion\centro_gestion_PRIVADO.xlsx y web en docs\
echo Subir el Excel SOLO al Drive privado del Centro. Luego: git add docs ^& push.
pause
exit /b 0
:error
echo.
echo ERROR: revisa que Supabase este despierto y que exista .env
pause
exit /b 1
