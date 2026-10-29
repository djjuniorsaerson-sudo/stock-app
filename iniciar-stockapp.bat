@echo off
setlocal EnableExtensions DisableDelayedExpansion
title Iniciar StockApp

set "STOCKAPP_ROOT=%~dp0"
cd /d "%STOCKAPP_ROOT%"

echo.
echo ========================================
echo              StockApp
echo ========================================
echo.

rem Si Docker existe y el motor responde, iniciar el stack de produccion.
where docker >nul 2>nul
if not errorlevel 1 (
    docker info >nul 2>nul
    if not errorlevel 1 (
        if not exist "%STOCKAPP_ROOT%.env" (
            echo [ERROR] Docker esta disponible, pero falta el archivo .env.
            echo Copie .env.example como .env y complete sus secretos.
            echo.
            pause
            exit /b 1
        )

        echo Iniciando StockApp con Docker Compose...
        docker compose up -d --build
        if errorlevel 1 (
            echo.
            echo [ERROR] Docker Compose no pudo iniciar StockApp.
            pause
            exit /b 1
        )

        echo Esperando a que los servicios respondan...
        ping 127.0.0.1 -n 5 >nul
        start "" "http://localhost"
        echo.
        echo StockApp esta disponible en http://localhost
        ping 127.0.0.1 -n 4 >nul
        exit /b 0
    )
)

rem Alternativa local cuando Docker no esta instalado o no esta iniciado.
echo Docker no esta disponible. Se utilizara el entorno local.
echo.

if not exist "%STOCKAPP_ROOT%backend\.venv\Scripts\python.exe" (
    echo [ERROR] No existe backend\.venv\Scripts\python.exe.
    echo Abra una consola en la carpeta backend y ejecute:
    echo     python -m venv .venv
    echo     .venv\Scripts\python.exe -m pip install -e ".[dev]"
    echo.
    pause
    exit /b 1
)

if not exist "%STOCKAPP_ROOT%frontend\node_modules" (
    echo [ERROR] No existe frontend\node_modules.
    echo Abra una consola en la carpeta frontend y ejecute:
    echo     npm install
    echo.
    pause
    exit /b 1
)

if exist "%STOCKAPP_ROOT%.env" (
    for /f "usebackq eol=# tokens=1,* delims==" %%A in ("%STOCKAPP_ROOT%.env") do set "%%A=%%B"
) else (
    set "OWNER_EMAIL=propietario@example.com"
    set "OWNER_PASSWORD=CambiarAhora123!"
    set "OWNER_NAME=Propietario"
)

rem El modo local utiliza SQLite y cookies compatibles con localhost.
set "APP_ENV=development"
set "DATABASE_URL=sqlite:///./stockapp.db"
set "SESSION_COOKIE_SECURE=false"

echo Preparando la base de datos local...
pushd "%STOCKAPP_ROOT%backend"
call ".venv\Scripts\alembic.exe" upgrade head
if errorlevel 1 (
    popd
    echo.
    echo [ERROR] No se pudieron ejecutar las migraciones.
    pause
    exit /b 1
)

call ".venv\Scripts\python.exe" -m app.seed
if errorlevel 1 (
    popd
    echo.
    echo [ERROR] No se pudieron crear los datos iniciales.
    pause
    exit /b 1
)
popd

echo Iniciando API y frontend...
start "StockApp - Backend" /D "%STOCKAPP_ROOT%backend" cmd.exe /k "set APP_ENV=development&& set DATABASE_URL=sqlite:///./stockapp.db&& set SESSION_COOKIE_SECURE=false&& .venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000"
start "StockApp - Frontend" /D "%STOCKAPP_ROOT%frontend" cmd.exe /k "npm run dev -- --host 127.0.0.1"

ping 127.0.0.1 -n 5 >nul
start "" "http://127.0.0.1:5173"

echo.
echo StockApp esta disponible en http://127.0.0.1:5173
if not exist "%STOCKAPP_ROOT%.env" (
    echo Usuario inicial: propietario@example.com
    echo Contrasena inicial: CambiarAhora123!
    echo Cambie la contrasena despues del primer ingreso.
)
echo Para detener StockApp, cierre las ventanas Backend y Frontend.
echo.
ping 127.0.0.1 -n 6 >nul
exit /b 0

