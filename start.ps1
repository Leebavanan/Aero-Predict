#requires -Version 5.1
<#
.SYNOPSIS
    One-step launcher for AeroPredict AI.

.DESCRIPTION
    Checks the backend Python environment, rebuilds missing artifacts and the
    frontend production build, then starts FastAPI on http://127.0.0.1:<Port>
    serving both the API and the web console. Opens the browser when ready.

.PARAMETER Port
    TCP port for the local server (default 8000).

.PARAMETER NoBrowser
    Do not open the default browser after the server becomes healthy.

.PARAMETER Reload
    Start uvicorn with --reload for backend development.

.EXAMPLE
    .\start.ps1
.EXAMPLE
    .\start.ps1 -Port 8010 -NoBrowser
#>
[CmdletBinding()]
param(
    [ValidateRange(1, 65535)]
    [int]$Port = 8000,
    [switch]$NoBrowser,
    [switch]$Reload
)

$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$backend = Join-Path $root "backend"
$frontend = Join-Path $root "frontend"
$artifacts = Join-Path $backend "artifacts"

function Find-BackendPython {
    $candidates = New-Object System.Collections.Generic.List[string]

    $py = Get-Command py -ErrorAction SilentlyContinue
    if ($py) {
        try {
            $exe = (& py -3 -c "import sys; print(sys.executable)" 2>$null | Select-Object -First 1)
            if ($LASTEXITCODE -eq 0 -and $exe) { $candidates.Add($exe.Trim()) }
        } catch { }
    }

    foreach ($name in @("python", "python3")) {
        $cmd = Get-Command $name -ErrorAction SilentlyContinue
        if ($cmd -and $cmd.Source -and $cmd.Source -notlike "*WindowsApps*") {
            $candidates.Add($cmd.Source)
        }
    }

    foreach ($exe in ($candidates | Select-Object -Unique)) {
        if (-not (Test-Path -LiteralPath $exe)) { continue }
        try {
            & $exe -c "import fastapi, uvicorn, pandas, sklearn, xgboost, joblib" 2>$null | Out-Null
            if ($LASTEXITCODE -eq 0) { return $exe }
        } catch { }
    }
    return $null
}

Write-Host ""
Write-Host "  AeroPredict AI" -ForegroundColor Cyan
Write-Host "  Aircraft engine health intelligence - decision support" -ForegroundColor DarkGray
Write-Host ""

# 1. Python environment -------------------------------------------------------
$python = Find-BackendPython
if (-not $python) {
    Write-Host "No Python interpreter with the backend dependencies was found." -ForegroundColor Red
    Write-Host "Install them from the backend folder with:"
    Write-Host "    pip install -r requirements.txt"
    Write-Host "and run this script again."
    exit 1
}
Write-Host "Python: $python"

# 2. Trained artifacts --------------------------------------------------------
$requiredArtifacts = @(
    "model_bundle.joblib",
    "fleet.json",
    "model_insights.json",
    "raw_windows.json",
    "twin_profiles.json"
)
$missing = @($requiredArtifacts | Where-Object { -not (Test-Path -LiteralPath (Join-Path $artifacts $_)) })
if ($missing.Count -gt 0) {
    Write-Host "Artifacts missing ($($missing -join ', ')). Running the training pipeline..." -ForegroundColor Yellow
    $rawTrain = Join-Path $backend "data\raw\train_FD001.txt"
    if (-not (Test-Path -LiteralPath $rawTrain)) {
        Write-Host "Raw FD001 files are missing from backend\data\raw. Cannot train." -ForegroundColor Red
        exit 1
    }
    Push-Location $backend
    try {
        & $python (Join-Path $backend "scripts\train.py")
        if ($LASTEXITCODE -ne 0) { throw "Training pipeline failed with exit code $LASTEXITCODE." }
    } finally {
        Pop-Location
    }
}

# 3. Frontend production build ------------------------------------------------
$distIndex = Join-Path $frontend "dist\index.html"
if (-not (Test-Path -LiteralPath $distIndex)) {
    $npm = Get-Command npm -ErrorAction SilentlyContinue
    if (-not $npm) {
        Write-Host "Frontend build not found and npm is not on PATH. The API will run without the web console." -ForegroundColor Yellow
    } else {
        Push-Location $frontend
        try {
            if (-not (Test-Path -LiteralPath (Join-Path $frontend "node_modules"))) {
                Write-Host "Installing frontend dependencies (npm ci)..."
                & npm ci --no-audit --no-fund
                if ($LASTEXITCODE -ne 0) { throw "npm ci failed with exit code $LASTEXITCODE." }
            }
            Write-Host "Building frontend (npm run build)..."
            & npm run build
            if ($LASTEXITCODE -ne 0) { throw "npm run build failed with exit code $LASTEXITCODE." }
        } finally {
            Pop-Location
        }
    }
}

# 4. Launch FastAPI (API + built web console) ---------------------------------
$browserJob = $null
if (-not $NoBrowser) {
    $browserJob = Start-Job -ArgumentList $Port -ScriptBlock {
        param($p)
        $health = "http://127.0.0.1:$p/api/health"
        for ($i = 0; $i -lt 80; $i++) {
            try {
                $response = Invoke-WebRequest -UseBasicParsing -Uri $health -TimeoutSec 2
                if ($response.StatusCode -eq 200) {
                    Start-Process "http://127.0.0.1:$p/"
                    break
                }
            } catch { }
            Start-Sleep -Milliseconds 500
        }
    }
}

$uvicornArgs = @("-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "$Port")
if ($Reload) { $uvicornArgs += "--reload" }

Write-Host ""
Write-Host "Starting AeroPredict AI at http://127.0.0.1:$Port/  (press Ctrl+C to stop)" -ForegroundColor Green
Write-Host "API documentation: http://127.0.0.1:$Port/api/docs"
Write-Host ""

Push-Location $backend
try {
    & $python @uvicornArgs
} finally {
    Pop-Location
    if ($browserJob) {
        Stop-Job -Job $browserJob -ErrorAction SilentlyContinue
        Remove-Job -Job $browserJob -Force -ErrorAction SilentlyContinue
    }
}
