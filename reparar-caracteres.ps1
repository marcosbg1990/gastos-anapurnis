# ============================================================
# ANAPURNIS - REPARACION SEGURA DE CARACTERES
# ============================================================
# Modo normal: solo muestra cambios.
# Modo -Aplicar: guarda respaldos y aplica correcciones.
#
# Archivos autorizados:
#   app/admin/AdminGastos.tsx
#   components/DashboardMovimientos.tsx
# ============================================================

param(
    [switch]$Aplicar
)

$ErrorActionPreference = "Stop"

$raiz = $PSScriptRoot

$archivos = @(
    "app/admin/AdminGastos.tsx",
    "components/DashboardMovimientos.tsx"
)

# UTF-8 estricto: no sustituir bytes invalidos silenciosamente.
$utf8Lectura = New-Object System.Text.UTF8Encoding($false, $true)
$utf8Escritura = New-Object System.Text.UTF8Encoding($false)

# Windows-1252 estricto.
$cp1252 = [System.Text.Encoding]::GetEncoding(
    1252,
    [System.Text.EncoderFallback]::ExceptionFallback,
    [System.Text.DecoderFallback]::ExceptionFallback
)

# Secuencias habituales de texto UTF-8 mal interpretado.
$patron = '(?:\u00C3|\u00C2|\u00E2|\u00F0|\uFFFD)'

function ContarErrores([string]$texto) {
    return [regex]::Matches($texto, $patron).Count
}

function RepararToken([string]$original) {

    $actual = $original

    # Hasta cuatro capas de codificacion incorrecta.
    for ($i = 0; $i -lt 4; $i++) {

        $antes = ContarErrores $actual

        if ($antes -eq 0) {
            break
        }

        try {
            $bytes = $cp1252.GetBytes($actual)
            $candidato = $utf8Lectura.GetString($bytes)
        }
        catch {
            break
        }

        # Rechazar conversiones incompletas o inseguras.
        if ($candidato.Contains([char]0xFFFD)) {
            break
        }

        if ($candidato -match '[\x00-\x08\x0B\x0C\x0E-\x1F]') {
            break
        }

        $despues = ContarErrores $candidato

        if ($despues -ge $antes) {
            break
        }

        $actual = $candidato
    }

    return $actual
}

function RepararTexto([string]$texto) {

    # Trabajar por fragmentos, no convertir el archivo entero.
    return [regex]::Replace(
        $texto,
        '\S+',
        [System.Text.RegularExpressions.MatchEvaluator]{
            param($coincidencia)

            $original = $coincidencia.Value

            if ((ContarErrores $original) -eq 0) {
                return $original
            }

            return RepararToken $original
        }
    )
}

Write-Host ""
Write-Host "ANAPURNIS - REPARACION DE CARACTERES" -ForegroundColor Cyan
Write-Host "=========================================="

if ($Aplicar) {
    Write-Host "MODO: APLICAR CAMBIOS" -ForegroundColor Yellow
}
else {
    Write-Host "MODO: VISTA PREVIA (SIN CAMBIOS)" -ForegroundColor Green
}

# Primero preparar y validar todos los cambios.
$pendientes = @()

foreach ($relativa in $archivos) {

    $ruta = Join-Path $raiz $relativa

    if (!(Test-Path -LiteralPath $ruta -PathType Leaf)) {
        throw "No existe el archivo: $relativa"
    }

    $original = [System.IO.File]::ReadAllText(
        $ruta,
        $utf8Lectura
    )

    $corregido = RepararTexto $original

    $lineasAntes = $original -split '\r\n|\n|\r'
    $lineasDespues = $corregido -split '\r\n|\n|\r'

    if ($lineasAntes.Count -ne $lineasDespues.Count) {
        throw "La cantidad de lineas ha cambiado: $relativa"
    }

    $cambios = @()

    for ($i = 0; $i -lt $lineasAntes.Count; $i++) {

        if ($lineasAntes[$i] -cne $lineasDespues[$i]) {

            $cambios += [PSCustomObject]@{
                Linea = $i + 1
                Antes = $lineasAntes[$i]
                Despues = $lineasDespues[$i]
            }
        }
    }

    Write-Host ""
    Write-Host "ARCHIVO: $relativa" -ForegroundColor Yellow
    Write-Host "Lineas con cambios propuestos: $($cambios.Count)"

    foreach ($cambio in $cambios) {

        Write-Host ""
        Write-Host "Linea $($cambio.Linea)" -ForegroundColor Cyan
        Write-Host "ANTES:   $($cambio.Antes)" -ForegroundColor Red
        Write-Host "DESPUES: $($cambio.Despues)" -ForegroundColor Green
    }

    if ($cambios.Count -gt 0) {

        $pendientes += [PSCustomObject]@{
            Ruta = $ruta
            Relativa = $relativa
            Original = $original
            Corregido = $corregido
            Cambios = $cambios.Count
        }
    }
}

Write-Host ""
Write-Host "=========================================="
Write-Host "Archivos con cambios: $($pendientes.Count)"

if (!$Aplicar) {

    Write-Host ""
    Write-Host "VISTA PREVIA TERMINADA." -ForegroundColor Green
    Write-Host "No se ha modificado ningun archivo."
    Write-Host ""
    Write-Host "Revisa las propuestas antes de aplicar."

    exit
}

if ($pendientes.Count -eq 0) {

    Write-Host "No hay correcciones seguras pendientes."
    exit
}

# ============================================================
# COPIAS DE SEGURIDAD ANTES DE ESCRIBIR
# ============================================================

$fecha = Get-Date -Format "yyyyMMdd_HHmmss"
$respaldo = Join-Path $raiz "respaldo_caracteres_$fecha"

New-Item -ItemType Directory -Path $respaldo | Out-Null

foreach ($item in $pendientes) {

    $destino = Join-Path $respaldo $item.Relativa
    $directorio = Split-Path $destino -Parent

    New-Item -ItemType Directory -Path $directorio -Force |
        Out-Null

    Copy-Item -LiteralPath $item.Ruta -Destination $destino

    # Comprobar que el respaldo es identico.
    $hashOriginal = (Get-FileHash -LiteralPath $item.Ruta -Algorithm SHA256).Hash
    $hashCopia = (Get-FileHash -LiteralPath $destino -Algorithm SHA256).Hash

    if ($hashOriginal -ne $hashCopia) {
        throw "Fallo verificando respaldo de $($item.Relativa)"
    }
}

Write-Host ""
Write-Host "Copias de seguridad verificadas." -ForegroundColor Green

# ============================================================
# APLICACION Y VERIFICACION
# ============================================================

foreach ($item in $pendientes) {

    [System.IO.File]::WriteAllText(
        $item.Ruta,
        $item.Corregido,
        $utf8Escritura
    )

    $verificacion = [System.IO.File]::ReadAllText(
        $item.Ruta,
        $utf8Lectura
    )

    if ($verificacion -cne $item.Corregido) {
        throw "Error verificando escritura: $($item.Relativa)"
    }

    Write-Host "CORREGIDO: $($item.Relativa)" -ForegroundColor Green
}

Write-Host ""
Write-Host "=========================================="
Write-Host "REPARACION TERMINADA" -ForegroundColor Green
Write-Host "Respaldo: $respaldo"
Write-Host ""
Write-Host "Revisa los cambios con Git antes de publicar."