# ============================================================
# ANAPURNIS - DIAGNOSTICO DE CARACTERES
# Solo lectura. No modifica archivos.
# ============================================================

$ErrorActionPreference = "Stop"

$raiz = $PSScriptRoot
$carpetas = @("app", "components", "lib")
$extensiones = @(".tsx", ".ts", ".css")

$utf8 = New-Object System.Text.UTF8Encoding($false, $true)

$patron = '[\u00C3\u00C2\u00E2\u00F0\uFFFD]'

$total = 0
$afectados = 0

Write-Host ""
Write-Host "DIAGNOSTICO DE ANAPURNIS" -ForegroundColor Cyan
Write-Host "===================================="

foreach ($carpeta in $carpetas) {

    $ruta = Join-Path $raiz $carpeta

    if (!(Test-Path $ruta)) {
        continue
    }

    $archivos = Get-ChildItem $ruta -Recurse -File |
        Where-Object { $_.Extension -in $extensiones }

    foreach ($archivo in $archivos) {

        $total++

        try {
            $contenido = [System.IO.File]::ReadAllText(
                $archivo.FullName,
                $utf8
            )

            $lineas = $contenido -split '\r\n|\n|\r'
            $sospechosas = @()

            for ($i = 0; $i -lt $lineas.Count; $i++) {

                if ($lineas[$i] -cmatch $patron) {
                    $sospechosas += ($i + 1)
                }
            }

            if ($sospechosas.Count -gt 0) {

                $afectados++

                $relativa = $archivo.FullName.Substring(
                    $raiz.Length
                )

                Write-Host ""
                Write-Host "ARCHIVO: $relativa" -ForegroundColor Yellow

                Write-Host "Lineas sospechosas: $($sospechosas.Count)"

                Write-Host "Numeros de linea: $($sospechosas -join ', ')"
            }

        }
        catch {
            Write-Host ""
            Write-Host "ERROR DE LECTURA: $($archivo.FullName)" -ForegroundColor Red
            Write-Host $_.Exception.Message
        }
    }
}

Write-Host ""
Write-Host "===================================="
Write-Host "RESUMEN" -ForegroundColor Cyan
Write-Host "Archivos analizados: $total"
Write-Host "Archivos sospechosos: $afectados"
Write-Host ""
Write-Host "No se ha modificado ningun archivo." -ForegroundColor Green